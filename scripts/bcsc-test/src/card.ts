import { contextHost } from './config.ts'
import { CliError, ExitCode } from './exit-codes.ts'
import { jsonFields, writeJson } from './output.ts'
import { readJson, sendApiRequest, type ApiRequest } from './request.ts'
import type { FlagValue, HandlerContext } from './spec.ts'
import { normalizeUsercode } from './usercode.ts'

interface CardEvent {
  cardEventType: 'SUSPEND' | 'UNSUSPEND' | 'CANCEL'
  done: string
  rejected: string
  confirm?: (usercode: string, host: string) => NonNullable<ApiRequest['confirm']>
}

const CARD_OUTCOME_UNKNOWN =
  'IAS may have applied the change. Running the same command again straight away is safe: it either applies the change or IAS rejects it with a 400 because the card is no longer in the state the command needs.'

// 501 keeps the shared text: IAS does not implement the operation, so nothing changed.
const serverErrors = (outcomeUnknown: string): Partial<Record<number, string>> =>
  Object.fromEntries(
    Array.from({ length: 100 }, (_, offset) => 500 + offset)
      .filter((status) => status !== 501)
      .map((status) => [status, `IAS answered with status ${status} after the request was sent. ${outcomeUnknown}`])
  )

// IAS answers success with 200 and no body; a login page, another 2xx or an unreadable body is not proof of a write.
const isEmptyOk = async (response: Response): Promise<boolean> => {
  if (response.status !== 200) return false
  try {
    return (await response.text()) === ''
  } catch {
    return false
  }
}

const errorsFor = (event: CardEvent, host: string): Partial<Record<number, string>> => ({
  400: event.rejected,
  404: `No card-status endpoint was found on ${host}. Check --hostname, and that the test API is deployed there.`,
  ...serverErrors(CARD_OUTCOME_UNKNOWN),
})

const cardEvent =
  (event: CardEvent) =>
  async (ctx: HandlerContext): Promise<number> => {
    const usercode = normalizeUsercode(ctx.args.usercode)
    const host = contextHost(ctx)
    const response = await sendApiRequest(ctx, host, {
      method: 'POST',
      path: `/accounts/${encodeURIComponent(usercode)}/card-status`,
      body: { cardEventType: event.cardEventType },
      errors: errorsFor(event, host),
      confirm: event.confirm?.(usercode, host),
      redirect: 'manual',
      outcomeUnknown: CARD_OUTCOME_UNKNOWN,
    })
    if (!response) return ExitCode.ok
    if (!(await isEmptyOk(response))) throw new CliError(`IAS answered unexpectedly. ${CARD_OUTCOME_UNKNOWN}`)
    ctx.io.stdout(`${event.done} the card for ${usercode} on ${host}.\n`)
    return ExitCode.ok
  }

export const suspend = cardEvent({
  cardEventType: 'SUSPEND',
  done: 'Suspended',
  rejected:
    'IAS rejected the suspension. It accepts one only while the current card is Activated. The usercode may be unknown or have no card, or the card may already be Suspended or Deactivated; if an earlier run failed without a clear answer, it may have worked.',
})

export const unsuspend = cardEvent({
  cardEventType: 'UNSUSPEND',
  done: 'Unsuspended',
  rejected:
    'IAS rejected the unsuspension. It accepts one only while the current card is Suspended. The usercode may be unknown or have no card, or the card may already be Activated, or Deactivated, which cannot be unsuspended; if an earlier run failed without a clear answer, it may have worked.',
})

export const cancel = cardEvent({
  cardEventType: 'CANCEL',
  done: 'Cancelled',
  rejected:
    'IAS rejected the cancellation. It accepts one only while the current card is Activated or Suspended. The usercode may be unknown or have no card, or the card may already be Deactivated; if an earlier run failed without a clear answer, it may have worked.',
  confirm: (usercode, host) => ({
    notice:
      'Cancelling deactivates the card, and `card unsuspend` cannot reverse it: IAS rejects every status change on a Deactivated card.',
    question: `Cancel the card for ${usercode} on ${host}?`,
  }),
})

const RENEW_OUTCOME_UNKNOWN =
  'IAS may have issued the new card. Running the command again is not a plain retry: each successful run retires the current card and issues another, and if this run worked the same date is now the current expiry, so a second run is expected to be a replace. This command cannot undo a renewal or look up the new CSN, so if you need the CSN, treat the test account as used.'

const RENEW_REJECTED =
  "IAS rejected the renewal. For an Activated card it accepts the current expiry date (a replace) or a date later than both today and the current expiry (a renew). For a Deactivated card it accepts those two dates only before the card's expiry date, and reports either as a renew. It rejects a Suspended card, an unknown usercode, a usercode with no card, and any other date, including an earlier one."

export const RENEW_JSON_FIELDS = ['csn', 'registrationProcessType']

const PROCESS_VERB = new Map([
  ['RENEW_SERVICES_CARD', 'Renewed'],
  ['REPLACE_SERVICES_CARD', 'Replaced'],
])

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

const isCalendarDate = (value: string): boolean => {
  const match = CALENDAR_DATE.exec(value)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(0)
  // setUTCFullYear keeps years below 100 as written; a rolled-over date (30 February, month 13) no longer matches.
  date.setUTCFullYear(year, month - 1, day)
  return year > 0 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// Past dates are valid: IAS accepts one that equals the card's current expiry, as a replace.
const checkCardExpiry = (flag: FlagValue): string => {
  if (typeof flag !== 'string' || flag === '') {
    throw new CliError('--expiry is required. Pass a calendar date as YYYY-MM-DD, e.g. 2036-12-01. Nothing was sent.')
  }
  if (!isCalendarDate(flag)) {
    throw new CliError(
      `"${flag}" is not a valid expiry. Use a calendar date as YYYY-MM-DD, e.g. 2036-12-01. Nothing was sent.`
    )
  }
  return flag
}

const isNonBlank = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

// The response is the only copy of the new CSN, and the registration process type says whether IAS renewed or replaced.
const issuedCard = async (response: Response): Promise<{ csn: string; registrationProcessType: string }> => {
  const body = response.status === 200 ? await readJson(response) : undefined
  const { csn, registrationProcessType } = (body ?? {}) as Record<string, unknown>
  const processType = String(registrationProcessType)
  if (!isNonBlank(csn) || !PROCESS_VERB.has(processType)) {
    throw new CliError(`IAS answered unexpectedly. ${RENEW_OUTCOME_UNKNOWN}`)
  }
  return { csn, registrationProcessType: processType }
}

export const renew = async (ctx: HandlerContext): Promise<number> => {
  const fields = jsonFields(ctx.flags, RENEW_JSON_FIELDS)
  const usercode = normalizeUsercode(ctx.args.usercode)
  const cardExpiryDate = checkCardExpiry(ctx.flags.expiry)
  const host = contextHost(ctx)
  const response = await sendApiRequest(ctx, host, {
    method: 'POST',
    path: `/accounts/${encodeURIComponent(usercode)}/card-renewal`,
    body: { cardExpiryDate },
    errors: {
      400: RENEW_REJECTED,
      404: `No card-renewal endpoint was found on ${host}. Check --hostname, and that the test API is deployed there.`,
      ...serverErrors(RENEW_OUTCOME_UNKNOWN),
    },
    confirm: {
      notice:
        'This retires the current card and issues a new one with a new CSN. It cannot be undone, and running it again issues another card. IAS may also retire other cards and update mobile app registrations for the same person; what the device shows has not been verified.',
      question: `Renew or replace the card for ${usercode} on ${host} with expiry ${cardExpiryDate}?`,
    },
    redirect: 'manual',
    outcomeUnknown: RENEW_OUTCOME_UNKNOWN,
  })
  if (!response) return ExitCode.ok
  const card = await issuedCard(response)
  if (fields) writeJson(ctx, fields, card)
  else
    ctx.io.stdout(
      `${PROCESS_VERB.get(card.registrationProcessType)} the card for ${usercode} on ${host}.\nCSN: ${card.csn}\n`
    )
  return ExitCode.ok
}
