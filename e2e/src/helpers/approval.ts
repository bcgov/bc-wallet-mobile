import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describeError } from '../api/http.js'
import { decideVerification, normalizeUsercode, type Decision } from '../api/ias-test.js'
import { TestUsers } from '../constants.js'
import { approvalSourceFor } from '../support/approval-routes.js'
import { getTestUser, getUsercode } from '../support/context.js'
import { clearQueuedSubmission } from '../support/send-video-queue.js'
import { withDriverKeepalive } from './driver-keepalive.js'
import { personaLabel, type PersonaLabel } from './redact.js'

/**
 * Normalizes BIRTH_DATE to YYYY-MM-DD regardless of input format.
 * Accepts "19840913", "1984/09/13", or "1984-09-13".
 */
function normalizeBirthdate(value: string): string {
  const digits = value.replaceAll(/\D/g, '')
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  }
  return value
}

const loginModuleUrl = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/login.mjs')).href

/** Default budget for a drain: generous for a full queue, well inside mocha's 600 s test/hook timeout. */
const DRAIN_TIMEOUT_MS = 150_000

export interface RegistrationDocument {
  typeId: string
  number: string
}

export type ApproveInPersonInput =
  | {
      flow: 'photo'
      cardSerialNumber: string
      cardBirthdate: string
    }
  | {
      flow: 'non-photo'
      cardSerialNumber: string
      cardBirthdate: string
      document: RegistrationDocument
    }
  | {
      flow: 'non-bcsc'
      documents: RegistrationDocument[]
    }

type ApproveInPersonLoginInput = ApproveInPersonInput extends infer T
  ? T extends { flow: infer F }
    ? T & { flow: F; userCode: string }
    : never
  : never

/**
 * The two send-video review queues, by the portal's names for them: the regular FIFO (the dashboard's
 * "Other Verify Requests", where a cardholder's upload lands) and Specialist Review (where a cardless
 * registration lands, and where an agent's "Transfer Request to Specialist" moves anything else).
 */
export type ReviewQueue = 'regular' | 'specialist'

/** Where a submission for this identity queues: a cardless registration (its serial reads "N/A") lands in the specialist queue. */
export function reviewQueueFor(identity: Pick<SendVideoReviewIdentity, 'cardSerialNumber'>): ReviewQueue {
  return identity.cardSerialNumber.trim().toUpperCase() === 'N/A' ? 'specialist' : 'regular'
}

/** Who the claimed request must be for. Checked before any decision, and never guessed at. */
export interface SendVideoReviewIdentity {
  /** Guards the claim. A cardless registration has no card, and the portal shows 'N/A' for it. */
  cardSerialNumber: string
  /** The real guard for a cardless request, where every serial reads the same. */
  surname: string
  /** Also picks the identity match, on the flows where the portal asks for one. */
  firstName: string
  /** The submitting device's platform: the personas are shared, so the other platform's upload of the same person is foreign. */
  platform?: 'ios' | 'android'
}

export type SendVideoReviewInput =
  | ({
      decision: 'approve'
    } & SendVideoReviewIdentity)
  | ({
      decision: 'reject'
      /** Reason text the app shows the user on the cancelled-review screen — tests assert it verbatim. */
      verificationComment: string
      /** Internal portal note; defaults to verificationComment. */
      comment?: string
      /** Portal reject-reason id; defaults to '22' (additional person in photo or video). */
      typeReasonId?: string
    } & SendVideoReviewIdentity)

/** An identity plus the label logs use for it — the serial and name themselves never reach a log line. */
type LabelledIdentity = SendVideoReviewIdentity & { persona: PersonaLabel }

/** What the portal review claimed and decided — for the journey's logs and its decision-timeout message. */
export interface ClaimedRequestSummary {
  requestIdentifier: string
  queue: ReviewQueue
  /** Whose request it was, as a log may say it: a persona key, or `foreign`. */
  persona: string
  claimedName: string
  claimedSerial: string
  /** "iOS 18.6" / "Android 15" as the portal renders it; '' when the page did not say. */
  claimedOs: string
  claimedAppVersion: string
  videoDate: string
}

/** What a send-video review decided: the request the portal claimed, or the test API's decision on the usercode. */
export type SendVideoReview = ({ source: 'idcheck' } & ClaimedRequestSummary) | { source: 'api'; decision: Decision }

/** A review as a log line or a timeout message may name it: never the serial, the name or the code. */
export function describeReview(review: SendVideoReview): string {
  if (review.source === 'api') return `the test API recorded ${review.decision} for this journey's usercode`
  return `the portal review decided ${review.queue} request ${review.requestIdentifier} (${review.persona}, ${review.claimedOs || 'os unknown'})`
}

/**
 * What a drain rejects. `e2e` (the default) rejects only the journeys' personas; anyone else's request
 * is moved from the regular queue to the specialist queue, or left alone at the head of the specialist
 * queue. `all` rejects everything queued — a deliberate manual cleanup, never a default.
 */
export type DrainScope = 'e2e' | 'all'

export interface DrainSendVideoQueueOptions {
  /** Defaults to E2E_QUEUE_DRAIN_SCOPE, else 'e2e'. */
  scope?: DrainScope
  maxClaims?: number
  /** The reason the portal records against each rejected request. */
  reason?: string
  /** The note each moved request carries into the specialist queue (scope e2e). */
  transferComment?: string
  /** Budget for the WHOLE drain — login plus ~5 round trips per queued request. */
  timeoutMs?: number
  /** Log in and read which queues hold work; claim nothing. */
  dryRun?: boolean
}

export interface DrainSendVideoQueueResult {
  /** The e2e personas' requests (every request, under scope `all`). */
  rejected: ClaimedRequestSummary[]
  /** Anyone else's, moved from the regular queue to the specialist queue. */
  transferred: ClaimedRequestSummary[]
  /** Anyone else's at the head of the specialist queue: released and left there, with that queue. */
  released: ClaimedRequestSummary[]
  /** Queues still showing a claim button when the drain ended. */
  queuesWithWork: ReviewQueue[]
  /** Set when work was still queued: a specialist queue left alone, the claim cap, or a decision that did not stick. */
  stoppedReason?: string
}

type LoginModule = {
  approveInPersonLogin: (input: ApproveInPersonLoginInput, options?: { signal?: AbortSignal }) => Promise<void>
  reviewSendVideoLogin: (
    input: SendVideoReviewInput & { persona: PersonaLabel },
    options?: { signal?: AbortSignal; claimTimeoutMs?: number }
  ) => Promise<ClaimedRequestSummary>
  drainSendVideoQueue: (options: {
    scope: DrainScope
    personas: LabelledIdentity[]
    reason?: string
    transferComment?: string
    maxClaims?: number
    dryRun?: boolean
    signal?: AbortSignal
  }) => Promise<DrainSendVideoQueueResult>
}

/** The IDCheck portal script, loaded lazily so a journey only pays for it at the approval step. */
async function loadLoginModule(): Promise<LoginModule> {
  return (await import(loginModuleUrl)) as LoginModule
}

/** The submitting device's platform when this runs inside a wdio session; the CLI has none. */
function currentPlatform(): 'ios' | 'android' | undefined {
  if (typeof driver === 'undefined') return undefined
  return driver.isIOS ? 'ios' : 'android'
}

/** One call keyed by the code alone: no sign-in, no serial, no birthdate. */
async function approveInPersonThroughApi(usercode: string, flow: ApproveInPersonInput['flow']): Promise<void> {
  const startedAt = Date.now()
  try {
    // The token and the decision each retry a refused connection, which together can outlast Sauce's idle limit.
    await withDriverKeepalive(() => decideVerification(usercode, 'COUNTER', 'APPROVE'))
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startedAt
    throw new Error(
      `In-person approval failed after ${elapsedMs}ms (flow=${flow}, source=api): ${describeError(error)}`,
      {
        cause: error,
      }
    )
  }
  console.log(`[approval] The test API recorded the approval in ${Date.now() - startedAt}ms`)
}

/**
 * Approve an in-person verification request: with one call to the IAS test API, or by driving the
 * IDCheck portal in-process, whichever the route table names for the flow (src/support/approval-routes.ts).
 *
 * Strips dashes/spaces from the formatted code (e.g. "PEDD-RJUW" → "PEDDRJUW")
 * before passing it on. For card-tap flows ('photo', 'non-photo') the portal's
 * birthdate is normalized to YYYY-MM-DD on the way through.
 *
 * @param formattedCode - The confirmation code as displayed in the app (XXXX-XXXX)
 * @param input - Flow selector + per-flow inputs. The API takes none of them: the code is its only key
 * @param timeoutMs - The portal's budget for the WHOLE chain (a browser sign-in when no session is cached
 *   yet, then ~10 sequential SIT round trips), not per request — so a thin budget always expires on the
 *   last one, `approve`, whatever was actually slow. The per-step `[idcheck]` timings tell them apart.
 *   Sized for a cold sign-in that waits out a TOTP window (parity) and resubmits one code (up to ~75 s)
 *   plus the round trips.
 */
export async function approveInPersonRequest(
  formattedCode: string,
  input: ApproveInPersonInput,
  timeoutMs = 120_000
): Promise<void> {
  const code = normalizeUsercode(formattedCode)
  const source = approvalSourceFor('counter', input.flow)
  // The code stays out of this log and the errors below: it approves the request, and Sauce/CI logs are remote.
  console.log(`[approval] Approving in-person request (flow=${input.flow}, source=${source})`)
  if (source === 'api') return approveInPersonThroughApi(code, input.flow)

  const loginInput: ApproveInPersonLoginInput =
    input.flow === 'non-bcsc'
      ? { ...input, userCode: code }
      : { ...input, cardBirthdate: normalizeBirthdate(input.cardBirthdate), userCode: code }

  const { approveInPersonLogin } = await loadLoginModule()

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()

  try {
    // The chain can outlast Sauce's 90 s idle limit: a cold sign-in waiting out a TOTP window, a resubmitted code.
    await withDriverKeepalive(() => approveInPersonLogin(loginInput, { signal: controller.signal }))
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startedAt
    const message = error instanceof Error ? error.message : String(error)
    // Our own abort surfaces from undici as a bare "This operation was aborted" — name it as OUR budget
    // so it is never mistaken for a portal rejection.
    const detail = controller.signal.aborted
      ? `the ${timeoutMs}ms budget for the whole IDCheck chain ran out (see the per-step [idcheck] timings for where it went)`
      : message
    throw new Error(`In-person approval failed after ${elapsedMs}ms (flow=${input.flow}): ${detail}`)
  } finally {
    clearTimeout(timeoutId)
  }
}

/** Which run and device a decline came from, for the note the test API stores with it. Never who it was for. */
function declineNote(reason: string): string {
  const run = process.env.GITHUB_RUN_ID ? `run ${process.env.GITHUB_RUN_ID}` : 'a local run'
  return `e2e ${run} (${currentPlatform() ?? 'no device'}): ${reason}`
}

/** One call keyed by the journey's usercode (`readUsercode` in src/flows/verify.ts): no claim, no queue. */
async function reviewSendVideoThroughApi(input: SendVideoReviewInput): Promise<SendVideoReview> {
  const decision: Decision = input.decision === 'approve' ? 'APPROVE' : 'DECLINE'
  const comments =
    input.decision === 'reject'
      ? { userMessage: input.verificationComment, internalComment: input.comment ?? declineNote('scripted review') }
      : {}
  const startedAt = Date.now()
  try {
    await withDriverKeepalive(() => decideVerification(getUsercode(), 'SEND_VIDEO', decision, comments))
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startedAt
    throw new Error(`Send-video ${input.decision} failed after ${elapsedMs}ms (source=api): ${describeError(error)}`, {
      cause: error,
    })
  }
  clearQueuedSubmission()
  console.log(`[approval] The test API recorded the ${decision} in ${Date.now() - startedAt}ms`)
  return { source: 'api', decision }
}

/**
 * Decline this journey's own undecided send-video request through the test API: the teardown for an
 * upload the journey never got to review. The user is never shown the message.
 */
export async function withdrawSendVideoRequest(): Promise<void> {
  const comments = { userMessage: 'This test request was withdrawn.', internalComment: declineNote('journey teardown') }
  await withDriverKeepalive(() => decideVerification(getUsercode(), 'SEND_VIDEO', 'DECLINE', comments))
}

/**
 * Review (approve or reject) a queued send-video verification request, as the route table names for
 * the journey's holder (src/support/approval-routes.ts): one call to the IAS test API keyed by the
 * usercode, or the IDCheck portal driven in-process. Says which request that was.
 *
 * On the portal:
 * The portal's queue is a blind FIFO claim, so the script polls until the submission appears and
 * refuses to review one that is not for the expected person on the expected platform. It works for
 * every card type: the review form is echoed back as rendered, which covers the extra document and
 * name fields an added photo ID or a cardless registration brings, and the identity-match step a
 * cardless one inserts.
 *
 * @param input - Decision + who the request must be for (reject adds the reason fields)
 * @param timeoutMs - Budget for the WHOLE chain — dominated by the claim polling (up to 120s in the
 *   script) plus the sign-in and the decision round trips, so a thin budget expires mid-poll.
 */
export async function reviewSendVideoRequest(
  input: SendVideoReviewInput,
  timeoutMs = 180_000
): Promise<SendVideoReview> {
  const platform = input.platform ?? currentPlatform()
  // Logs and errors name the persona, never the serial or the name: Sauce/CI logs are remote.
  const persona = personaLabel(input)
  const source = approvalSourceFor('send-video', getTestUser().flow)
  console.log(
    `[approval] Reviewing send-video request (decision=${input.decision}, persona=${persona}, ` +
      `platform=${platform ?? 'any'}, source=${source})`
  )
  if (source === 'api') return reviewSendVideoThroughApi(input)

  const { reviewSendVideoLogin } = await loadLoginModule()

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()

  try {
    const claimed = await withDriverKeepalive(() =>
      reviewSendVideoLogin({ ...input, platform, persona }, { signal: controller.signal })
    )
    clearQueuedSubmission()
    const review: SendVideoReview = { source: 'idcheck', ...claimed }
    console.log(`[approval] Decided: ${describeReview(review)}`)
    return review
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startedAt
    const message = error instanceof Error ? error.message : String(error)
    // Our own abort surfaces from undici as a bare "This operation was aborted" — name it as OUR budget
    // so it is never mistaken for a portal rejection.
    const detail = controller.signal.aborted
      ? `the ${timeoutMs}ms budget for the whole IDCheck chain ran out (see the per-step [idcheck] timings for where it went)`
      : message
    throw new Error(`Send-video ${input.decision} failed after ${elapsedMs}ms (persona=${persona}): ${detail}`)
  } finally {
    clearTimeout(timeoutId)
  }
}

/** The personas the journeys submit as — what `scope: 'e2e'` keeps a drain to. */
export const E2E_SEND_VIDEO_PERSONAS: LabelledIdentity[] = Object.entries(TestUsers).map(([persona, user]) => ({
  persona: persona as PersonaLabel,
  cardSerialNumber: user.cardSerial,
  surname: user.lastName,
  firstName: user.firstName,
}))

/** The drain scope to use: an explicit one, else E2E_QUEUE_DRAIN_SCOPE, else 'e2e'. */
export function resolveDrainScope(scope?: DrainScope): DrainScope {
  if (scope) return scope
  const fromEnv = process.env.E2E_QUEUE_DRAIN_SCOPE
  if (fromEnv === 'all' || fromEnv === 'e2e') return fromEnv
  if (fromEnv) console.warn(`[queue] Unknown E2E_QUEUE_DRAIN_SCOPE "${fromEnv}" — draining with scope 'e2e'`)
  return 'e2e'
}

/**
 * Clear the e2e personas' requests out of the SIT send-video review queues, so the next upload is the
 * head the scripted review claims. The queues are shared with the UAT team and the other platform's
 * run — which is why the journeys never run send-video on two platforms at once, and why anyone
 * else's request is never rejected: at the head of the regular queue it is moved to the Specialist
 * Review queue for a person to work, at the head of the specialist queue it is left alone.
 */
export async function drainSendVideoQueue(
  options: DrainSendVideoQueueOptions = {}
): Promise<DrainSendVideoQueueResult> {
  const scope = resolveDrainScope(options.scope)
  const timeoutMs = options.timeoutMs ?? DRAIN_TIMEOUT_MS
  console.log(`[queue] ${options.dryRun ? 'Inspecting' : 'Draining'} the send-video review queue (scope=${scope})`)

  const { drainSendVideoQueue: drain } = await loadLoginModule()

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = Date.now()

  try {
    const result = await withDriverKeepalive(() =>
      drain({
        scope,
        personas: E2E_SEND_VIDEO_PERSONAS,
        reason: options.reason,
        transferComment: options.transferComment,
        maxClaims: options.maxClaims,
        dryRun: options.dryRun,
        signal: controller.signal,
      })
    )
    const stopped = result.stoppedReason ? ` — ${result.stoppedReason}` : ''
    console.log(
      `[queue] Drained in ${Date.now() - startedAt}ms: ${result.rejected.length} rejected, ` +
        `${result.transferred.length} moved to the specialist queue, ${result.released.length} released${stopped}`
    )
    return result
  } catch (error: unknown) {
    const elapsedMs = Date.now() - startedAt
    const message = error instanceof Error ? error.message : String(error)
    const detail = controller.signal.aborted
      ? `the ${timeoutMs}ms budget for the whole drain ran out (see the per-step [idcheck] timings for where it went)`
      : message
    throw new Error(`Queue drain failed after ${elapsedMs}ms (scope=${scope}): ${detail}`)
  } finally {
    clearTimeout(timeoutId)
  }
}

/** Markdown for a drain result — what the CI step summary and the CLI print. */
export function renderDrainSummary(result: DrainSendVideoQueueResult, scope: DrainScope): string {
  const lines = [`### Send-video review queue drain (scope: ${scope})`, '']
  const rows = [
    ...result.rejected.map((request) => ({ action: 'rejected', ...request })),
    ...result.transferred.map((request) => ({ action: 'moved to specialist', ...request })),
    ...result.released.map((request) => ({ action: 'released', ...request })),
  ]
  if (rows.length === 0) {
    lines.push(
      result.queuesWithWork.length === 0
        ? 'Queue already empty — nothing to do.'
        : `Nothing touched; work still queued in: ${result.queuesWithWork.join(', ')}.`
    )
  } else {
    lines.push(
      '| Action | Queue | Request | Persona | Device | App | Video date |',
      '| --- | --- | --- | --- | --- | --- | --- |'
    )
    for (const row of rows) {
      lines.push(
        `| ${row.action} | ${row.queue} | ${row.requestIdentifier} | ${row.persona} | ` +
          `${row.claimedOs || '?'} | ${row.claimedAppVersion || '?'} | ${row.videoDate || '?'} |`
      )
    }
  }
  if (result.stoppedReason) {
    lines.push('', `⚠️ Stopped early: ${result.stoppedReason}`)
  }
  return lines.join('\n')
}
