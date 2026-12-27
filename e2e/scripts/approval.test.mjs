/**
 * Who approves a request (src/support/approval-routes.ts, src/helpers/approval.ts): which source
 * answers for which channel and flow, what the API path sends, and what its log and its failure may say. A fake host stands in for the
 * test API; the portal is never reached. Every value is made up.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { IasTestApiError } from '../src/api/ias-test.ts'
import { TestUsers } from '../src/constants.ts'
import { approveInPersonRequest, reviewSendVideoRequest, withdrawSendVideoRequest } from '../src/helpers/approval.ts'
import { APPROVAL_ROUTES, approvalOverride, approvalSourceFor, mintsHolders } from '../src/support/approval-routes.ts'
import { setTestUser, setUsercode } from '../src/support/context.ts'
import { hasQueuedSubmission, markSubmissionQueued } from '../src/support/send-video-queue.ts'

const ENV_KEYS = ['E2E_APPROVAL_SOURCE', 'IAS_TEST_API_HOST', 'IAS_TEST_API_CLIENT_ID', 'IAS_TEST_API_CLIENT_SECRET']
const DISPLAYED_CODE = 'ABCD-2345'
const CODE = 'ABCD2345'
const SERIAL = 'C00000001'
const BIRTHDATE = '19981114'
const PASSPORT = 'XY48291573'

const PHOTO = { flow: 'photo', cardSerialNumber: SERIAL, cardBirthdate: BIRTHDATE }
const NON_PHOTO = { ...PHOTO, flow: 'non-photo', document: { typeId: '12', number: PASSPORT } }
const FLOWS = ['photo', 'non-photo', 'non-bcsc']

let saved = {}
let hosts = 0

// The client caches a token per host, so every test talks to a host of its own.
beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))
  process.env.E2E_APPROVAL_SOURCE = 'api'
  process.env.IAS_TEST_API_HOST = `https://ias-approval-${++hosts}.test`
  process.env.IAS_TEST_API_CLIENT_ID = 'e2e.unit.test.client'
  process.env.IAS_TEST_API_CLIENT_SECRET = 'not-a-real-secret'
})
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const json = (status, body) => new Response(JSON.stringify(body), { status })

/**
 * Stand in for the test API and for the console: a token for the asking, `decide()` for every other
 * request, and whatever the approval logs kept in `lines`.
 */
function fakeApi(t, decide = () => json(200, { status: 'VERIFIED' })) {
  const api = { requests: [], lines: [] }
  t.mock.method(console, 'log', (...args) => api.lines.push(args.join(' ')))
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url)
    if (pathname === '/oauth2/token') {
      return json(200, { access_token: 'token', token_type: 'Bearer', expires_in: 3599, scope: 'test-idv-verify' })
    }
    api.requests.push({ path: pathname, body: JSON.parse(init.body) })
    return decide()
  })
  return api
}

/** Nothing a remote log may hold: the code in either form, or what the portal would have been given. */
function assertNamesNoHolder(text) {
  for (const value of [CODE, DISPLAYED_CODE, SERIAL, BIRTHDATE, PASSPORT]) {
    assert.ok(!text.includes(value), `a holder value reached a log or an error: ${text}`)
  }
}

// --- source -----------------------------------------------------------------------------------------

/** Who decides each flow on a channel. */
const sourcesOn = (channel) => FLOWS.map((flow) => approvalSourceFor(channel, flow))

test('unset, the table decides each channel, and a holder without a card stays with the portal', () => {
  for (const source of [undefined, '', '  ']) {
    if (source === undefined) delete process.env.E2E_APPROVAL_SOURCE
    else process.env.E2E_APPROVAL_SOURCE = source
    assert.equal(approvalOverride(), undefined)
    for (const channel of ['counter', 'send-video']) {
      const row = APPROVAL_ROUTES[channel]
      assert.deepEqual(sourcesOn(channel), [row, row, 'idcheck'])
    }
    assert.equal(mintsHolders(), Object.values(APPROVAL_ROUTES).includes('api'))
  }
})

test('api puts every channel on the test API, except a holder without a card', () => {
  process.env.E2E_APPROVAL_SOURCE = ' API '
  assert.equal(approvalOverride(), 'api')
  assert.equal(mintsHolders(), true)
  assert.deepEqual(sourcesOn('counter'), ['api', 'api', 'idcheck'])
  assert.deepEqual(sourcesOn('send-video'), ['api', 'api', 'idcheck'])
})

test('idcheck puts every channel on the portal', () => {
  process.env.E2E_APPROVAL_SOURCE = ' IDCheck '
  assert.equal(approvalOverride(), 'idcheck')
  assert.equal(mintsHolders(), false)
  assert.deepEqual(sourcesOn('counter'), ['idcheck', 'idcheck', 'idcheck'])
  assert.deepEqual(sourcesOn('send-video'), ['idcheck', 'idcheck', 'idcheck'])
})

test('an unknown source is refused rather than guessed', async (t) => {
  const api = fakeApi(t)
  process.env.E2E_APPROVAL_SOURCE = 'portal'
  assert.throws(() => approvalOverride(), /use api or idcheck/)
  for (const flow of FLOWS) assert.throws(() => approvalSourceFor('counter', flow), /use api or idcheck/)
  await assert.rejects(approveInPersonRequest(DISPLAYED_CODE, PHOTO), /use api or idcheck/)
  assert.equal(api.requests.length, 0)
})

// --- the API path -----------------------------------------------------------------------------------

test('the test API is sent a counter approval keyed by the code alone', async (t) => {
  const api = fakeApi(t)
  await approveInPersonRequest(DISPLAYED_CODE, PHOTO)
  await approveInPersonRequest(CODE, NON_PHOTO)

  const decision = {
    path: `/test/idv/v1/verifications/${CODE}/decision`,
    body: { channel: 'COUNTER', decision: 'APPROVE' },
  }
  assert.deepEqual(api.requests, [decision, decision])
})

test('the log names the flow and the source, never the code', async (t) => {
  const api = fakeApi(t)
  await approveInPersonRequest(DISPLAYED_CODE, NON_PHOTO)

  assert.equal(api.lines[0], '[approval] Approving in-person request (flow=non-photo, source=api)')
  assert.match(api.lines[1], /^\[approval\] The test API recorded the approval in \d+ms$/)
  assert.equal(api.lines.length, 2)
  assertNamesNoHolder(api.lines.join('\n'))
})

test('a code that is not a confirmation code is refused before any request', async (t) => {
  const api = fakeApi(t)
  await assert.rejects(approveInPersonRequest('ABCD', PHOTO), /Invalid confirmation code/)
  assert.equal(api.requests.length, 0)
})

test('a host without the decision route fails the approval by name', async (t) => {
  fakeApi(t, () => new Response(null, { status: 403 }))
  const error = await approveInPersonRequest(DISPLAYED_CODE, PHOTO).catch((caught) => caught)

  assert.match(error.message, /^In-person approval failed after \d+ms \(flow=photo, source=api\): POST /)
  assert.match(error.message, /verifications\/<usercode>\/decision \(COUNTER APPROVE\) → 403/)
  assert.match(error.message, /this build does not have the route/)
  assertNamesNoHolder(error.message)
  assert.ok(error.cause instanceof IasTestApiError)
  assert.equal(error.cause.kind, 'route-absent')
})

test('a code the API does not know fails the approval, with the reason kept for the caller', async (t) => {
  fakeApi(t, () => new Response(null, { status: 400 }))
  const error = await approveInPersonRequest(DISPLAYED_CODE, PHOTO).catch((caught) => caught)

  assert.match(error.message, /source=api\).*→ 400 \(empty body\): the usercode is unknown/)
  assertNamesNoHolder(error.message)
  assert.equal(error.cause.kind, 'unknown-usercode')
})

// --- send-video on the API ----------------------------------------------------------------------------

/** Who a send-video request is for, as the journeys pass it: made-up values, no persona. */
const HOLDER = { cardSerialNumber: SERIAL, surname: 'TESTER', firstName: 'PAT', platform: 'android' }

/** A photo-card journey that has read its usercode, as `readUsercode` leaves it. */
function journeyWithUsercode() {
  setTestUser(TestUsers.photo)
  setUsercode(CODE)
}

test('a send-video review on the API decides the usercode the journey read', async (t) => {
  let answers = 0
  const api = fakeApi(t, () => json(200, { status: ++answers === 1 ? 'VERIFIED' : 'DECLINED' }))
  journeyWithUsercode()
  markSubmissionQueued()

  assert.deepEqual(await reviewSendVideoRequest({ decision: 'approve', ...HOLDER }), {
    source: 'api',
    decision: 'APPROVE',
  })
  assert.equal(hasQueuedSubmission(), false)
  await reviewSendVideoRequest({ decision: 'reject', verificationComment: 'Your video was unclear.', ...HOLDER })

  assert.deepEqual(api.requests[0], {
    path: `/test/idv/v1/verifications/${CODE}/decision`,
    body: { channel: 'SEND_VIDEO', decision: 'APPROVE' },
  })
  const { channel, decision, userMessage, internalComment } = api.requests[1].body
  assert.deepEqual(
    { channel, decision, userMessage },
    { channel: 'SEND_VIDEO', decision: 'DECLINE', userMessage: 'Your video was unclear.' }
  )
  assert.match(internalComment, /^e2e (run \d+|a local run) \(no device\): scripted review$/)
  assertNamesNoHolder(api.lines.join('\n'))
})

test('a send-video review on the API needs the usercode read first', async (t) => {
  const api = fakeApi(t)
  setTestUser(TestUsers.photo)
  await assert.rejects(
    reviewSendVideoRequest({ decision: 'approve', ...HOLDER }),
    /No usercode was read for this journey/
  )
  assert.equal(api.requests.length, 0)
})

test('while SEND_VIDEO is not built, the review fails by name and keeps the code out', async (t) => {
  fakeApi(t, () => new Response(null, { status: 501 }))
  journeyWithUsercode()
  const error = await reviewSendVideoRequest({ decision: 'approve', ...HOLDER }).catch((caught) => caught)

  assert.match(error.message, /^Send-video approve failed after \d+ms \(source=api\): .*\(SEND_VIDEO APPROVE\) → 501/)
  assert.equal(error.cause.kind, 'not-implemented')
  assertNamesNoHolder(error.message)
})

test('a journey that never reviewed its upload withdraws it with a decline', async (t) => {
  const api = fakeApi(t, () => json(200, { status: 'DECLINED' }))
  journeyWithUsercode()
  await withdrawSendVideoRequest()

  const { channel, decision, userMessage, internalComment } = api.requests[0].body
  assert.deepEqual({ channel, decision }, { channel: 'SEND_VIDEO', decision: 'DECLINE' })
  assert.ok(userMessage && internalComment.endsWith('journey teardown'))
})
