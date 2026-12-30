import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import {
  CARD_TYPES,
  CREATE_ACCOUNT_STRING_FIELDS,
  DECISIONS,
  MAX_COMMENT_LENGTH,
  VERIFICATION_CHANNELS,
} from '../src/app/test-api/dto/test-api.dto.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { IdentityStore, SEED_IDENTITIES } from '../src/common/store/identity.store.js'
import { createTestApp } from './support/app.js'
import { requestValidator, responseProperties, responseValidator, spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DECISION_SPEC_PATH = '/verifications/{usercode}/decision'
// The spec drives the URLs the suite calls.
const API_ROOT = spec.servers[0].url
const TOKEN_URL = spec.components.securitySchemes.iasOAuth2.flows.clientCredentials.tokenUrl
const ACCOUNTS = `${API_ROOT}/accounts`
const decisionPath = (usercode: string) =>
  `${API_ROOT}${DECISION_SPEC_PATH.replace('{usercode}', encodeURIComponent(usercode))}`

// The CreateCardIdentityRequest the app's e2e client sends (ias-test.ts mintIdentity) and what it reads back.
type Created = { csn: string; birthDate: string; transactionId: string }
type AuthorizeBody = { user_code: string; device_code: string; verification_options: string }
type ErrorBody = { error: string; message: string }
type TokenBody = { access_token: string; token_type: string; expires_in: number; scope: string }
type RequestsBody = { requests: { route: string; status: number | null; scenario: string | null }[] }

const pad = (value: number) => String(value).padStart(2, '0')
const isoDate = (date: Date) => date.toISOString().slice(0, 10)
const today = () => isoDate(new Date())
// Two days, so a midnight crossing between this call and the request cannot make it today.
const inTwoDays = () => isoDate(new Date(Date.now() + 2 * 86_400_000))
const yearsAgo = (years: number) => {
  const now = new Date()
  const month = now.getUTCMonth() + 1
  const leap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const year = now.getUTCFullYear() - years
  const day = month === 2 && now.getUTCDate() === 29 && !leap(year) ? 28 : now.getUTCDate()
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`
}

describe('test API (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  afterAll(async () => {
    await app.close()
  })

  const issueCard = (body: Record<string, unknown>) => request(server).post(ACCOUNTS).send(body)
  const decideVerification = (usercode: string, body: Record<string, unknown>) =>
    request(server).post(decisionPath(usercode)).send(body)
  const counter = (decision: 'APPROVE' | 'DECLINE', comments: Record<string, string> = {}) => ({
    channel: 'COUNTER',
    decision,
    ...comments,
  })
  const DECLINE = counter('DECLINE', { userMessage: 'Photo unclear', internalComment: 'Blurry' })

  const authorize = async (csn: string, birthDate: string, clientId = 'client-a') => {
    const discovery = await request(server).get(DISCOVERY)
    const endpoint = new URL(
      (discovery.body as { device_authorization_endpoint: string }).device_authorization_endpoint
    )
    return request(server).post(endpoint.pathname).type('form').send({
      response_type: 'device_code',
      client_id: clientId,
      scope: 'openid',
      card_serial_number: csn,
      birth_date: birthDate,
    })
  }

  const pendingUserCode = async (clientId = 'client-a') => {
    const created = (await issueCard({ cardType: 'STANDALONE' }).expect(200)).body as Created
    const res = await authorize(created.csn, created.birthDate, clientId)
    expect(res.status).toBe(200)
    const body = res.body as AuthorizeBody
    return { userCode: body.user_code, deviceCode: body.device_code, created, authorized: body }
  }

  const record = (deviceCode: string) => app.get(DeviceCodeStore).get(deviceCode)
  const identityCount = () => app.get(IdentityStore).list().length

  describe('create, look up, decide', () => {
    it('takes the token the client asks for, creates a card, authorizes it and approves the registration', async () => {
      const tokenRes = await request(server)
        .post(TOKEN_URL)
        .auth('runner', 'secret')
        .type('form')
        .send({ grant_type: 'client_credentials', scope: 'test-idv-accounts test-idv-verify' })
        .expect(200)
      const { access_token: bearer } = tokenRes.body as TokenBody
      expect(typeof bearer).toBe('string')
      expect(bearer).not.toBe('')

      const createRes = await request(server)
        .post(ACCOUNTS)
        .set('Authorization', `Bearer ${bearer}`)
        .send({
          cardType: 'STANDALONE',
          surname: 'AUTOTESTABCDEFGH',
          givenName1: 'SHAGGY',
          gender: 'M',
          birthDate: '1998-11-14',
          groupingLabel: 'e2e-local-tester-ios',
        })
        .expect(200)
      const created = createRes.body as Created
      expect(Object.keys(created).sort()).toEqual(['birthDate', 'csn', 'transactionId'])
      expect(created.birthDate).toBe('1998-11-14')
      expect(created.transactionId).not.toBe('')

      const authorized = await authorize(created.csn, created.birthDate)
      expect(authorized.status).toBe(200)
      const { user_code: userCode, device_code: deviceCode } = authorized.body as AuthorizeBody
      const identity = app.get(IdentityStore).getByCsn(created.csn)
      expect(identity).toBeDefined()
      const before = structuredClone(record(deviceCode))
      expect(before?.identityId).toBe(identity?.id)

      const decided = await request(server)
        .post(decisionPath(userCode))
        .set('Authorization', `Bearer ${bearer}`)
        .send(counter('APPROVE'))
      expect(decided.status).toBe(200)
      expect(decided.body).toEqual({ status: 'VERIFIED' })
      expect(record(deviceCode)).toEqual({ ...before, status: DeviceCodeStatus.Approved })
      expect(record(deviceCode)?.identityId).toBe(identity?.id)
    })

    it('answers the create call with a serial number the app accepts', async () => {
      const created = (await issueCard({ cardType: 'COMBO' }).expect(200)).body as Created
      // The app's SERIAL_PATTERN (validation.ts) and parseDcn (card-serial.ts).
      expect(created.csn).toMatch(/^[A-Za-z0-9]{3,15}$/)
      expect(created.csn).toMatch(/^0*([ACE-HJ-NPR-UW-Z]\d{8})$/)
    })

    it('stores what was sent and generates what was not', async () => {
      const created = (
        await issueCard({
          cardType: 'NONPHOTO',
          surname: 'Tester',
          givenName1: 'Casey',
          givenName2: 'Lee',
          givenName3: 'Sam',
          gender: 'F',
          cardAddressLine1: '9 Test Rd',
          postalCode: 'V8V 1A1',
        }).expect(200)
      ).body as Created
      const stored = app.get(IdentityStore).getByCsn(created.csn)
      expect(stored).toMatchObject({
        cardType: 'NONPHOTO',
        familyName: 'Tester',
        givenName: 'Casey',
        middleNames: 'Lee Sam',
        gender: 'F',
        address: { streetAddress: '9 Test Rd', postalCode: 'V8V 1A1', region: 'BC', country: 'CA' },
      })

      const generated = app
        .get(IdentityStore)
        .getByCsn(((await issueCard({ cardType: 'STANDALONE' }).expect(200)).body as Created).csn)
      expect(generated?.familyName).toMatch(/^FAKE[A-Z]{8}$/)
      expect(generated?.givenName).not.toBe('')
      expect(['M', 'F', 'X']).toContain(generated?.gender)
      expect(generated?.address.postalCode).toMatch(/^V\d[A-Z] \d[A-Z]\d$/)
    })

    it('draws generated birth dates from 16 to 80 by default and from ageFrom to ageTo when given', async () => {
      for (let index = 0; index < 20; index += 1) {
        const { birthDate } = (await issueCard({ cardType: 'COMBO' }).expect(200)).body as Created
        expect(birthDate <= yearsAgo(16) && birthDate >= yearsAgo(80)).toBe(true)
      }
      const bounded = (await issueCard({ cardType: 'COMBO', ageFrom: 30, ageTo: 30 }).expect(200)).body as Created
      expect(bounded.birthDate).toBe(yearsAgo(30))
    })
  })

  describe('a decision', () => {
    it('declines with the message, then approves and drops it', async () => {
      const { userCode, deviceCode } = await pendingUserCode()

      const declined = await decideVerification(userCode, DECLINE)
      expect(declined.status).toBe(200)
      expect(declined.body).toEqual({ status: 'DECLINED' })
      expect(record(deviceCode)).toMatchObject({ status: DeviceCodeStatus.Denied, userMessage: 'Photo unclear' })

      const approved = await decideVerification(userCode, counter('APPROVE'))
      expect(approved.body).toEqual({ status: 'VERIFIED' })
      expect(record(deviceCode)?.status).toBe(DeviceCodeStatus.Approved)
      expect(record(deviceCode)).not.toHaveProperty('userMessage')
    })

    it('answers 501 with an empty body for LIVE_VIDEO and changes nothing', async () => {
      const { userCode, deviceCode } = await pendingUserCode()
      const pending = structuredClone(record(deviceCode))

      const res = await decideVerification(userCode, { channel: 'LIVE_VIDEO', decision: 'APPROVE' })
      expect(res.status).toBe(501)
      expect(res.text).toBe('')
      expect(record(deviceCode)).toEqual(pending)

      await decideVerification(userCode, DECLINE).expect(200)
      const declined = structuredClone(record(deviceCode))
      const again = await decideVerification(userCode, { channel: 'LIVE_VIDEO', decision: 'APPROVE' })
      expect(again.status).toBe(501)
      expect(record(deviceCode)).toEqual(declined)
    })

    it('answers LIVE_VIDEO with an unknown usercode 501, not 400', async () => {
      const res = await decideVerification('NOSUCHCODE', { channel: 'LIVE_VIDEO', decision: 'APPROVE' })
      expect(res.status).toBe(501)
      expect(res.text).toBe('')
    })

    it('answers SEND_VIDEO with an unknown usercode 400 with an empty body', async () => {
      const res = await decideVerification('NOSUCHCODE', { channel: 'SEND_VIDEO', decision: 'APPROVE' })
      expect(res.status).toBe(400)
      expect(res.text).toBe('')
    })

    it('answers SEND_VIDEO with nothing submitted 400 with an empty body and changes nothing', async () => {
      const { userCode, deviceCode } = await pendingUserCode()
      const pending = structuredClone(record(deviceCode))

      const res = await decideVerification(userCode, { channel: 'SEND_VIDEO', decision: 'APPROVE' })
      expect(res.status).toBe(400)
      expect(res.text).toBe('')
      expect(record(deviceCode)).toEqual(pending)
    })

    it('answers an unknown usercode 400 with an empty body', async () => {
      const res = await decideVerification('NOSUCHCODE', counter('APPROVE'))
      expect(res.status).toBe(400)
      expect(res.text).toBe('')
    })

    it('answers a path under the API root that is not served 404 not_implemented', async () => {
      const res = await request(server).post(`${API_ROOT}/accounts/ABC/no-such-operation`).send({})
      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: 'not_implemented' })
    })
  })

  describe('a formatted usercode', () => {
    it('resolves, as a lower-case dashed code, to the stored record and client for the decision and the scenario', async () => {
      const { userCode, deviceCode } = await pendingUserCode('client-a')
      expect(userCode).toMatch(/^[A-HJ-NP-Z]{8}$/)
      const formatted = `${userCode.slice(0, 4)}-${userCode.slice(4)}`.toLowerCase()

      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'test_api_decision', usercode: formatted, fault: { status: 503 }, lifetime: 'once' })
        .expect(200)

      const faulted = await decideVerification(formatted, counter('APPROVE'))
      expect(faulted.status).toBe(503)
      expect(record(deviceCode)?.status).toBe(DeviceCodeStatus.Pending)

      const decided = await decideVerification(formatted, counter('APPROVE'))
      expect(decided.body).toEqual({ status: 'VERIFIED' })
      expect(record(deviceCode)).toMatchObject({ userCode, clientId: 'client-a', status: DeviceCodeStatus.Approved })

      const byUsercode = (await request(server).get(`/__fake/requests?usercode=${formatted}`)).body as RequestsBody
      const byClient = (await request(server).get('/__fake/requests?client_id=client-a')).body as RequestsBody
      const decisions = (log: RequestsBody) => log.requests.filter((entry) => entry.route === 'test_api_decision')
      expect(decisions(byUsercode).map((entry) => entry.status)).toEqual([200, 503])
      expect(decisions(byClient)).toEqual(decisions(byUsercode))
    })

    it('matches a spaced, mixed-case code too', async () => {
      const { userCode, deviceCode } = await pendingUserCode()
      const spaced = `${userCode.slice(0, 3)} ${userCode.slice(3).toLowerCase()}`
      await decideVerification(spaced, counter('APPROVE')).expect(200)
      expect(record(deviceCode)?.status).toBe(DeviceCodeStatus.Approved)
    })
  })

  describe('the birth date range', () => {
    it.each([
      ['1900-01-01', () => ({ birthDate: '1900-01-01' })],
      ['today', () => ({ birthDate: today() })],
      ['a generated age of 0', () => ({ ageFrom: 0, ageTo: 0 })],
      ['a generated age of 120', () => ({ ageFrom: 120, ageTo: 120 })],
    ])('accepts %s, and the new identity authorizes', async (_name, fields) => {
      const created = (await issueCard({ cardType: 'COMBO', ...fields() }).expect(200)).body as Created
      expect((await authorize(created.csn, created.birthDate)).status).toBe(200)
    })

    it.each([
      ['a date before 1900', () => ({ birthDate: '1899-12-31' })],
      ['a year before 1000', () => ({ birthDate: '0099-01-01' })],
      ['two days ahead', () => ({ birthDate: inTwoDays() })],
      ['an ageTo of 121', () => ({ ageTo: 121 })],
    ])('rejects %s with 400 and saves nothing', async (_name, fields) => {
      const res = await issueCard({ cardType: 'COMBO', ...fields() })
      expect(res.status).toBe(400)
      expect(identityCount()).toBe(SEED_IDENTITIES.length)
    })
  })

  describe('the age fields', () => {
    it('rejects a non-integer ageFrom even when birthDate is sent', async () => {
      await issueCard({ cardType: 'COMBO', birthDate: '1990-01-01', ageFrom: 1.5 }).expect(400)
    })

    it('ignores a reversed range when birthDate is sent', async () => {
      await issueCard({ cardType: 'COMBO', birthDate: '1990-01-01', ageFrom: 50, ageTo: 10 }).expect(200)
    })

    it.each([{ ageFrom: 90 }, { ageTo: 10 }, { ageFrom: -1 }, { ageFrom: 40, ageTo: 30 }])(
      'rejects %j when generating',
      async (fields) => {
        await issueCard({ cardType: 'COMBO', ...fields }).expect(400)
      }
    )
  })

  describe('verification options', () => {
    const options = async (body: Record<string, unknown>) => {
      const created = (await issueCard(body).expect(200)).body as Created
      return ((await authorize(created.csn, created.birthDate)).body as AuthorizeBody).verification_options
    }

    it('offers an adult STANDALONE card, minted as the runner mints it, a live call', async () => {
      // The app's photo recipe (e2e/src/support/identity.ts).
      const photo = {
        cardType: 'STANDALONE',
        surname: 'AUTOTESTABCDEFGH',
        givenName1: 'SHAGGY',
        gender: 'M',
        birthDate: '1998-11-14',
        groupingLabel: 'e2e-local-tester-ios',
      }
      expect(await options(photo)).toBe('video_call back_check counter')
    })

    it('offers an adult COMBO card a live call and an adult NONPHOTO card the default', async () => {
      expect(await options({ cardType: 'COMBO', ageFrom: 30, ageTo: 30 })).toBe('video_call back_check counter')
      expect(await options({ cardType: 'NONPHOTO', ageFrom: 30, ageTo: 30 })).toBe('back_check counter')
    })

    it('offers a child counter only, whatever the card type', async () => {
      // The app's u12 recipe (e2e/src/support/identity.ts).
      const u12 = {
        cardType: 'STANDALONE',
        surname: 'AUTOTESTIJKLMNOP',
        givenName1: 'SCRAPPY',
        gender: 'M',
        birthDate: yearsAgo(6),
      }
      const child = (await issueCard(u12).expect(200)).body as Created
      const childAuth = await authorize(child.csn, child.birthDate)
      expect((childAuth.body as AuthorizeBody).verification_options).toBe('counter')

      expect(await options({ cardType: 'NONPHOTO', ageFrom: 6, ageTo: 6 })).toBe('counter')
    })
  })

  describe('no authentication', () => {
    it.each([
      ['no Authorization header', undefined],
      ['a garbage bearer', 'Bearer garbage'],
    ])('accepts create and decide with %s', async (_name, authorization) => {
      const withAuth = (req: request.Test) => (authorization ? req.set('Authorization', authorization) : req)
      const created = (await withAuth(request(server).post(ACCOUNTS)).send({ cardType: 'COMBO' }).expect(200))
        .body as Created
      const { user_code: userCode } = (await authorize(created.csn, created.birthDate)).body as AuthorizeBody
      await withAuth(request(server).post(decisionPath(userCode)))
        .send(counter('APPROVE'))
        .expect(200)
    })
  })

  describe('POST /oauth2/token', () => {
    it('answers a client-credentials grant with the fields the client reads', async () => {
      const res = await request(server)
        .post(TOKEN_URL)
        .auth('runner', 'secret')
        .type('form')
        .send({ grant_type: 'client_credentials', scope: 'test-idv-verify' })
      expect(res.status).toBe(200)
      const body = res.body as TokenBody
      expect(Object.keys(body).sort()).toEqual(['access_token', 'expires_in', 'scope', 'token_type'])
      expect(typeof body.access_token).toBe('string')
      expect(body.access_token).not.toBe('')
      expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'test-idv-verify' })
    })

    it('answers a call with no body or credentials, granting both scopes', async () => {
      const res = await request(server).post(TOKEN_URL)
      expect(res.status).toBe(200)
      expect((res.body as TokenBody).scope).toBe('test-idv-accounts test-idv-verify')
    })
  })

  describe('the OpenAPI contract', () => {
    const createValid = requestValidator('/accounts')
    const decisionValid = requestValidator(DECISION_SPEC_PATH)

    describe('structure', () => {
      it('serves the documented operations under the documented server and token URL', () => {
        expect(spec.servers).toEqual([{ url: '/test/idv/v1' }])
        const flow = spec.components.securitySchemes.iasOAuth2.flows.clientCredentials
        expect(flow.tokenUrl).toBe('/oauth2/token')
        expect(Object.keys(flow.scopes).sort()).toEqual(['test-idv-accounts', 'test-idv-verify'])
        expect(Object.keys(spec.paths[DECISION_SPEC_PATH].post?.responses ?? {}).sort()).toEqual(['200', '501'])
      })

      it('compiles every served operation schema', () => {
        expect(() => {
          for (const path of ['/accounts', DECISION_SPEC_PATH]) {
            requestValidator(path)
            responseValidator(path)
          }
        }).not.toThrow()
      })

      it('matches the DTO constants to the spec', () => {
        const { schemas } = spec.components
        expect(schemas.CardType.enum).toEqual([...CARD_TYPES])
        expect(schemas.Decision.enum).toEqual([...DECISIONS])
        expect(schemas.VerificationChannel.enum).toEqual([...VERIFICATION_CHANNELS])
        expect(Object.keys(schemas.CreateCardIdentityRequest.properties ?? {}).sort()).toEqual(
          ['cardType', 'birthDate', 'ageFrom', 'ageTo', ...CREATE_ACCOUNT_STRING_FIELDS].sort()
        )
        const comments = schemas.VerificationDecisionRequest.properties
        expect(comments?.userMessage.maxLength).toBe(MAX_COMMENT_LENGTH)
        expect(comments?.internalComment.maxLength).toBe(MAX_COMMENT_LENGTH)
      })
    })

    describe('accepted requests and the responses to them', () => {
      it.each([
        ['cardType only', { cardType: 'COMBO' }],
        [
          'every field',
          Object.fromEntries([
            ['cardType', 'NONPHOTO'],
            ['birthDate', '2000-02-29'],
            ...CREATE_ACCOUNT_STRING_FIELDS.map((field) => [field, 'x']),
          ]),
        ],
        ['an age range', { cardType: 'STANDALONE', ageFrom: 20, ageTo: 30 }],
      ])('creates from %s', async (_name, body) => {
        expect(createValid(body)).toBe(true)
        const res = await issueCard(body as Record<string, unknown>)
        expect(res.status).toBe(200)
        expect(responseValidator('/accounts')(res.body)).toBe(true)
        expect(Object.keys(res.body as object).sort()).toEqual(responseProperties('/accounts').sort())
      })

      it.each([
        ['an approval', counter('APPROVE')],
        ['a decline', DECLINE],
      ])('decides %s', async (_name, body) => {
        expect(decisionValid(body)).toBe(true)
        const { userCode } = await pendingUserCode()
        const res = await decideVerification(userCode, body)
        expect(res.status).toBe(200)
        expect(responseValidator(DECISION_SPEC_PATH)(res.body)).toBe(true)
        expect(Object.keys(res.body as object).sort()).toEqual(responseProperties(DECISION_SPEC_PATH).sort())
      })
    })

    describe('requests the schema rejects, which the fake answers 400 with a message', () => {
      it.each([
        ['a missing cardType', { birthDate: '1990-01-01' }],
        ['an unknown cardType', { cardType: 'GOLD' }],
        ['a compact birthDate', { cardType: 'COMBO', birthDate: '19981114' }],
        ['an impossible birthDate', { cardType: 'COMBO', birthDate: '2023-02-30' }],
        ['a non-integer age', { cardType: 'COMBO', ageFrom: 20.5 }],
        ['a non-string surname', { cardType: 'COMBO', surname: 7 }],
      ])('create with %s', async (_name, body) => {
        expect(createValid(body)).toBe(false)
        const res = await issueCard(body)
        expect(res.status).toBe(400)
        expect(res.body as ErrorBody).toEqual({ error: 'invalid_request', message: expect.any(String) as string })
      })

      it.each([
        ['an unknown channel', { channel: 'PHONE', decision: 'APPROVE' }],
        ['an unknown decision', { channel: 'COUNTER', decision: 'MAYBE' }],
        ['a DECLINE without comments', { channel: 'COUNTER', decision: 'DECLINE' }],
        ['a DECLINE without an internalComment', { channel: 'COUNTER', decision: 'DECLINE', userMessage: 'No' }],
        ['a comment of 501 characters', { channel: 'COUNTER', decision: 'APPROVE', userMessage: 'x'.repeat(501) }],
      ])('decision with %s', async (_name, body) => {
        expect(decisionValid(body)).toBe(false)
        const { userCode } = await pendingUserCode()
        const res = await decideVerification(userCode, body)
        expect(res.status).toBe(400)
        expect(res.body as ErrorBody).toEqual({ error: 'invalid_request', message: expect.any(String) as string })
      })
    })

    describe('requests stricter than the schema', () => {
      it.each([
        ['cardType NA', () => ({ cardType: 'NA' })],
        ['a negative ageFrom', () => ({ cardType: 'COMBO', ageFrom: -1 })],
        ['a reversed range', () => ({ cardType: 'COMBO', ageFrom: 40, ageTo: 30 })],
        ['an ageTo over 120', () => ({ cardType: 'COMBO', ageTo: 121 })],
        ['a birthDate before 1900', () => ({ cardType: 'COMBO', birthDate: '1899-12-31' })],
        ['a birthDate after today', () => ({ cardType: 'COMBO', birthDate: inTwoDays() })],
      ])('create with %s', async (_name, makeBody) => {
        const body = makeBody()
        expect(createValid(body)).toBe(true)
        const res = await issueCard(body)
        expect(res.status).toBe(400)
        expect((res.body as ErrorBody).error).toBe('invalid_request')
      })

      it('rejects a DECLINE with blank comments', async () => {
        const body = { channel: 'COUNTER', decision: 'DECLINE', userMessage: ' ', internalComment: '' }
        expect(decisionValid(body)).toBe(true)
        const { userCode } = await pendingUserCode()
        await decideVerification(userCode, body).expect(400)
      })
    })
  })
})
