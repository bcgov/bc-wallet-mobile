import type { KeyObject } from 'node:crypto'
import { createPrivateKey, randomUUID } from 'node:crypto'

import { Logger } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { importJWK, jwtVerify, SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { IdentityStore } from '../src/common/store/identity.store.js'
import { decryptJwe } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'
import { requestValidator, responseProperties, responseValidator, spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const API = spec.servers[0].url
const STATUS_PATH = '/accounts/mobile-app/{usercode}/status'
const EXPIRY_PATH = '/accounts/mobile-app/{usercode}/expiry'
const EMAIL_PATH = '/registrations/{usercode}/email-verification/complete'
const A = 'client-a'
const B = 'client-b'
const KIDS: Record<string, string> = { [A]: 'device-key-a', [B]: 'device-key-b' }
const KEYS: Record<string, typeof DEVICE_KEY_A> = { [A]: DEVICE_KEY_A, [B]: DEVICE_KEY_B }
const privateKeys: Record<string, KeyObject> = {
  [A]: createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' }),
  [B]: createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' }),
}
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const VELMA_ADDRESS = 'velma.dinkley@example.test'
// Hand-written (first and last character of the local part kept), not computed by the fake.
const VELMA_MASKED = 'v***********y@example.test'
const REASON = { reason: 'REM123' }
const T0 = new Date('2030-06-15T01:30:00Z')
// The app's BCSCEvent and BCSCReason values for an approval, and the registration time of the clients below.
const AUTHORIZED = { bcsc_event: 'Authorization', bcsc_reason: 'Approved by Agent', bcsc_status_date: 1577934245 }
const GRANT_CARD_EXPIRY = 'June 14, 2035'

type Discovery = {
  token_endpoint: string
  userinfo_endpoint: string
  device_authorization_endpoint: string
  evidence_endpoint: string
  registration_endpoint: string
  jwks_uri: string
  issuer: string
}
type Jwk = Record<string, string>
type TokenBody = { access_token: string; refresh_token: string; id_token: string }
type Claims = Record<string, unknown>
type Person = { csn: string; birthdate: string }
type Registration = { deviceCode: string; userCode: string }
type Issued = TokenBody & Registration
type Entry = { route: string; status: number | null; scenario: string | null }

const iso = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z')
const minutesFrom = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000)

describe('test API: mobile app status, expiry and email completion (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let jwk: Jwk

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    jwk = ((await request(server).get(new URL(discovery.jwks_uri).pathname)).body as { keys: Jwk[] }).keys[0]
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    register(A)
    register(B)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  const register = (clientId: string) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(KEYS[clientId], KIDS[clientId])] },
      createdAt: new Date('2020-01-02T03:04:05.000Z'),
    })

  // Only Date is replaced, so sockets and supertest keep running on real timers.
  const setClock = (at: string | Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
  }

  const path = (url: string) => new URL(url).pathname

  const clientAssertion = (clientId: string) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS512' })
      .setIssuer(clientId)
      .setSubject(clientId)
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .sign(privateKeys[clientId])

  const tokenRequest = async (clientId: string, fields: Record<string, string>) =>
    request(server)
      .post(path(discovery.token_endpoint))
      .type('form')
      .send({
        client_id: clientId,
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: await clientAssertion(clientId),
        ...fields,
      })

  const authorize = async (clientId: string, person: Person = SHAGGY): Promise<Registration> => {
    const res = await request(server)
      .post(path(discovery.device_authorization_endpoint))
      .type('form')
      .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })
      .expect(200)
    const body = res.body as { device_code: string; user_code: string }
    return { deviceCode: body.device_code, userCode: body.user_code }
  }

  const decide = (userCode: string, body: object) =>
    request(server).post(`${API}/verifications/${userCode}/decision`).send(body)

  const approve = (userCode: string) => decide(userCode, { channel: 'COUNTER', decision: 'APPROVE' }).expect(200)

  const exchange = async (clientId: string, registration: Registration): Promise<Issued> => {
    const res = await tokenRequest(clientId, {
      grant_type: DEVICE_CODE_GRANT,
      device_code: registration.deviceCode,
      code: registration.userCode,
    })
    expect(res.status).toBe(200)
    return { ...(res.body as TokenBody), ...registration }
  }

  const issue = async (clientId: string, person: Person = SHAGGY): Promise<Issued> => {
    const registration = await authorize(clientId, person)
    await approve(registration.userCode)
    return exchange(clientId, registration)
  }

  const refresh = async (clientId: string, refreshToken: string): Promise<TokenBody> => {
    const res = await tokenRequest(clientId, { grant_type: 'refresh_token', refresh_token: refreshToken })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const userinfoClaims = async (accessToken: string, clientId = A): Promise<Claims> => {
    const res = await request(server)
      .get(path(discovery.userinfo_endpoint))
      .set('Authorization', `Bearer ${accessToken}`)
      .buffer(true)
    expect(res.status).toBe(200)
    const { plaintext } = decryptJwe(res.text, privateKeys[clientId])
    const { payload } = await jwtVerify(plaintext, await importJWK(jwk), {
      algorithms: ['RS512'],
      currentDate: new Date(),
    })
    return payload
  }

  const idTokenClaims = async (token: TokenBody, clientId = A): Promise<Claims> => {
    const { plaintext } = decryptJwe(token.id_token, privateKeys[clientId])
    const { payload } = await jwtVerify(plaintext, await importJWK(jwk), {
      algorithms: ['RS512'],
      currentDate: new Date(),
    })
    return payload
  }

  const appView = (claims: Claims) => ({
    bcsc_event: claims.bcsc_event,
    bcsc_reason: claims.bcsc_reason,
    bcsc_status_date: claims.bcsc_status_date,
    bcsc_devices_count: claims.bcsc_devices_count,
  })

  const toggle = (usercode: string, body?: unknown) => {
    const req = request(server).post(`${API}/accounts/mobile-app/${usercode}/status`)
    return body === undefined ? req : req.send(body as object)
  }

  const setExpiry = (usercode: string, body?: unknown) => {
    const req = request(server).post(`${API}/accounts/mobile-app/${usercode}/expiry`)
    return body === undefined ? req : req.send(body as object)
  }

  const complete = (usercode: string, body?: unknown) => {
    const req = request(server).post(`${API}/registrations/${usercode}/email-verification/complete`)
    return body === undefined ? req : req.send(body as object)
  }

  // The app's pre-verification JWT carries these two claims (createPreVerificationJWT in useEvidenceApi.tsx).
  const preVerificationJwt = (registration: Registration, clientId = A) =>
    new SignJWT({ client_id: clientId, device_code: registration.deviceCode })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(privateKeys[clientId])

  const addEmail = async (registration: Registration, address = VELMA_ADDRESS, clientId = A) =>
    request(server)
      .post(`${path(discovery.evidence_endpoint)}/v1/emails`)
      .set('Authorization', `Bearer ${await preVerificationJwt(registration, clientId)}`)
      .send({ email_address: address })
      .expect(201)

  const confirmEmail = async (registration: Registration, id: number, clientId = A) =>
    request(server)
      .put(`${path(discovery.evidence_endpoint)}/v1/emails/${id}`)
      .set('Authorization', `Bearer ${await preVerificationJwt(registration, clientId)}`)
      .send({ verification_code: '123456' })

  const pendingEmail = async (person: Person = VELMA) => {
    const registration = await authorize(A, person)
    await approve(registration.userCode)
    const { email_address_id: id } = (await addEmail(registration)).body as { email_address_id: number }
    return { registration, id }
  }

  const log = async (query: string) =>
    ((await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }).requests.reverse()

  const expectEmpty = (res: request.Response, status: number) => {
    expect(res.status).toBe(status)
    expect(res.text).toBe('')
  }

  const expectInvalid = (res: request.Response) => {
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'invalid_request', message: expect.any(String) as string })
  }

  describe('the OpenAPI contract', () => {
    const statusValid = requestValidator(STATUS_PATH)
    const expiryValid = requestValidator(EXPIRY_PATH)
    const emailValid = requestValidator(EMAIL_PATH)

    it('pins the vendored spec: it documents these response codes for the three paths', () => {
      expect(Object.keys(spec.paths[STATUS_PATH].post?.responses ?? {}).sort()).toEqual(['200', '400', '401', '403'])
      expect(Object.keys(spec.paths[EXPIRY_PATH].post?.responses ?? {}).sort()).toEqual(['200', '400', '401', '403'])
      expect(Object.keys(spec.paths[EMAIL_PATH].post?.responses ?? {}).sort()).toEqual(['204', '404', '409', '501'])
    })

    it('rejects an address that is not shaped like one', () => {
      expect(emailValid({ expectedEmailAddress: 'not-an-address' })).toBe(false)
    })

    it("accepts the bodies the app's e2e runner sends, and the expiry answer matches the response schema", async () => {
      expect(statusValid(REASON)).toBe(true)
      expect(emailValid({ expectedEmailAddress: VELMA_ADDRESS })).toBe(true)
      const body = { expiryDate: '2031-01-01T00:00:00Z' }
      expect(expiryValid(body)).toBe(true)

      const { userCode } = await issue(A)
      const res = await setExpiry(userCode, body)
      expect(res.status).toBe(200)
      expect(responseValidator(EXPIRY_PATH)(res.body)).toBe(true)
      expect(Object.keys(res.body as object).sort()).toEqual(responseProperties(EXPIRY_PATH).sort())
    })

    it('is looser than the fake where the spec allows it: fractional seconds pass the schema and are refused', async () => {
      const body = { expiryDate: '2031-01-01T00:00:00.000Z' }
      expect(expiryValid(body)).toBe(true)
      const { userCode } = await issue(A)
      expectInvalid(await setExpiry(userCode, body))
    })

    it.each([[{ expiryDate: '2031-13-01T00:00:00Z' }], [{ expiryDate: '2031-01-01' }], [{}], [{ expiryDate: 5 }]])(
      'rejects %j in the schema as the fake does',
      async (body) => {
        expect(expiryValid(body)).toBe(false)
        const { userCode } = await issue(A)
        expectInvalid(await setExpiry(userCode, body))
      }
    )
  })

  describe('POST /accounts/mobile-app/{usercode}/status', () => {
    it('answers 200 with an empty body, resolves a dashed lower-case usercode, and accepts a padded reason', async () => {
      const { userCode } = await issue(A)
      const formatted = `${userCode.slice(0, 4)}-${userCode.slice(4)}`.toLowerCase()
      expectEmpty(await toggle(formatted, { reason: ' REM123 ' }), 200)
    })

    it.each([
      ['missing', {}],
      ['blank', { reason: '   ' }],
      ['26 characters', { reason: 'A'.repeat(26) }],
      ['punctuated', { reason: 'REM-1' }],
      ['not a string', { reason: 123 }],
    ])('answers 400 with an error body when the reason is %s, and changes nothing', async (_name, body) => {
      const issued = await issue(A)
      expectInvalid(await toggle(issued.userCode, body))
      expect(appView(await idTokenClaims(await refresh(A, issued.refresh_token))).bcsc_devices_count).toBe(1)
    })

    it('answers 400 with an error body for no body at all', async () => {
      const { userCode } = await issue(A)
      expectInvalid(await toggle(userCode))
    })

    it('accepts 25 characters', async () => {
      const { userCode } = await issue(A)
      expectEmpty(await toggle(userCode, { reason: 'A'.repeat(25) }), 200)
    })

    it('answers 400 with an empty body for an unknown usercode, a pending registration and a declined one', async () => {
      expectEmpty(await toggle('NOSUCHCODE', REASON), 400)
      const pending = await authorize(A)
      expectEmpty(await toggle(pending.userCode, REASON), 400)
      const declined = await authorize(A)
      await decide(declined.userCode, {
        channel: 'COUNTER',
        decision: 'DECLINE',
        userMessage: 'No',
        internalComment: 'Why',
      }).expect(200)
      expectEmpty(await toggle(declined.userCode, REASON), 400)
    })

    it('answers 400 with an empty body for an expired app', async () => {
      const { userCode } = await issue(A)
      await setExpiry(userCode, { expiryDate: '2020-01-01T00:00:00Z' }).expect(200)
      expectEmpty(await toggle(userCode, REASON), 400)
    })

    it('validates the body before the usercode', async () => {
      expectInvalid(await toggle('NOSUCHCODE', {}))
    })
  })

  describe('POST /accounts/mobile-app/{usercode}/expiry', () => {
    it('answers 200 with the date as sent, keeping an offset and writing a zero offset as Z', async () => {
      setClock(T0)
      const { userCode } = await issue(A)
      for (const [sent, answered] of [
        ['2031-01-01T00:00:00Z', '2031-01-01T00:00:00Z'],
        ['2031-01-01T00:00:00-08:00', '2031-01-01T00:00:00-08:00'],
        ['2031-01-01T00:00:00+00:00', '2031-01-01T00:00:00Z'],
      ]) {
        const res = await setExpiry(userCode, { expiryDate: sent })
        expect(res.status).toBe(200)
        expect(res.body).toEqual({ expiryDate: answered })
      }
    })

    it.each([
      ['missing', {}],
      ['not a string', { expiryDate: 20310101 }],
      ['a date only', { expiryDate: '2031-01-01' }],
      ['without an offset', { expiryDate: '2031-01-01T00:00:00' }],
      ['an impossible month', { expiryDate: '2031-13-01T00:00:00Z' }],
      ['with fractional seconds', { expiryDate: '2031-01-01T00:00:00.500Z' }],
    ])('answers 400 with an error body when the date is %s', async (_name, body) => {
      const { userCode } = await issue(A)
      expectInvalid(await setExpiry(userCode, body))
    })

    it('answers 400 with an empty body for an unknown usercode, a pending registration, a suspended app and an expired one', async () => {
      const body = { expiryDate: '2031-01-01T00:00:00Z' }
      expectEmpty(await setExpiry('NOSUCHCODE', body), 400)
      expectEmpty(await setExpiry((await authorize(A)).userCode, body), 400)

      const { userCode } = await issue(A)
      await toggle(userCode, REASON).expect(200)
      expectEmpty(await setExpiry(userCode, body), 400)
      await toggle(userCode, REASON).expect(200)
      await setExpiry(userCode, { expiryDate: '2020-01-01T00:00:00Z' }).expect(200)
      expectEmpty(await setExpiry(userCode, body), 400)
    })
  })

  describe('POST /registrations/{usercode}/email-verification/complete', () => {
    it("answers 204 with an empty body, and the app's code no longer confirms", async () => {
      const { registration, id } = await pendingEmail()
      expectEmpty(await complete(registration.userCode, { expectedEmailAddress: VELMA_ADDRESS }), 204)
      expectEmpty(await confirmEmail(registration, id), 404)
    })

    it('answers 404 with an empty body for an unknown usercode, nothing pending and a second completion', async () => {
      const body = { expectedEmailAddress: VELMA_ADDRESS }
      expectEmpty(await complete('NOSUCHCODE', body), 404)

      const bare = await authorize(A, VELMA)
      expectEmpty(await complete(bare.userCode, body), 404)

      const { registration } = await pendingEmail()
      expectEmpty(await complete(registration.userCode, body), 204)
      expectEmpty(await complete(registration.userCode, body), 404)
    })

    it('answers 409 with an empty body for another address, leaving the verification confirmable by code', async () => {
      const { registration, id } = await pendingEmail()
      expectEmpty(await complete(registration.userCode, { expectedEmailAddress: 'someone.else@example.test' }), 409)
      expectEmpty(await complete(registration.userCode, { expectedEmailAddress: VELMA_ADDRESS.toUpperCase() }), 409)
      expect((await confirmEmail(registration, id)).status).toBe(200)
    })

    it.each([
      ['missing', {}],
      ['blank', { expectedEmailAddress: '  ' }],
      ['not a string', { expectedEmailAddress: 5 }],
      ['not an address', { expectedEmailAddress: 'velma' }],
    ])('answers 400 with an error body when the address is %s, and writes nothing', async (_name, body) => {
      const { registration, id } = await pendingEmail()
      expectInvalid(await complete(registration.userCode, body))
      expect((await confirmEmail(registration, id)).status).toBe(200)
    })

    it('answers 400 with an error body for no body at all', async () => {
      const { registration } = await pendingEmail()
      expectInvalid(await complete(registration.userCode))
    })

    it('validates the body before it looks the usercode up', async () => {
      expectInvalid(await complete('NOSUCHCODE', {}))
    })

    it('never returns or logs either address', async () => {
      const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((level) =>
        vi.spyOn(Logger.prototype, level)
      )
      const other = 'someone.else@example.test'
      const { registration } = await pendingEmail()
      const responses = [
        await complete(registration.userCode, { expectedEmailAddress: other }),
        await complete(registration.userCode, { expectedEmailAddress: 'not an address' }),
        await complete(registration.userCode, { expectedEmailAddress: VELMA_ADDRESS }),
        await complete(registration.userCode, { expectedEmailAddress: other }),
      ]

      const everything = JSON.stringify([
        responses.map((res) => [res.status, res.text, res.headers]),
        await log(`?client_id=${A}`),
        spies.map((spy) => spy.mock.calls),
      ])
      expect(spies[0].mock.calls.length).toBeGreaterThan(0)
      expect(everything).not.toContain('example.test')
      expect(everything).not.toContain('not an address')
    })
  })

  describe('across the three calls', () => {
    it('accepts a garbage bearer, as the API takes no authentication', async () => {
      const { userCode } = await issue(A)
      const { registration } = await pendingEmail()
      const garbage = { Authorization: 'Bearer garbage' }

      expectEmpty(await toggle(userCode, REASON).set(garbage), 200)
      expect((await setExpiry(userCode, { expiryDate: '2031-01-01T00:00:00Z' }).set(garbage)).status).toBe(400)
      expectEmpty(await toggle(userCode, REASON).set(garbage), 200)
      expect((await setExpiry(userCode, { expiryDate: '2031-01-01T00:00:00Z' }).set(garbage)).status).toBe(200)
      expectEmpty(await complete(registration.userCode, { expectedEmailAddress: VELMA_ADDRESS }).set(garbage), 204)
    })

    it('fires a once scenario set by usercode for that call only, logs it under the client, and changes nothing', async () => {
      const issued = await issue(A)
      const formatted = `${issued.userCode.slice(0, 4)}-${issued.userCode.slice(4)}`.toLowerCase()
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'test_api_mobile_app_status', usercode: formatted, fault: { status: 503 }, lifetime: 'once' })
        .expect(200)

      expect((await toggle(issued.userCode, REASON)).status).toBe(503)
      const afterFault = await refresh(A, issued.refresh_token)
      expect((await idTokenClaims(afterFault)).bcsc_devices_count).toBe(1)

      expectEmpty(await toggle(issued.userCode, REASON), 200)
      const afterToggle = await refresh(A, afterFault.refresh_token)
      expect((await idTokenClaims(afterToggle)).bcsc_devices_count).toBe(0)

      const entries = (await log(`?client_id=${A}`)).filter((entry) => entry.route === 'test_api_mobile_app_status')
      expect(entries.map((entry) => entry.status)).toEqual([503, 200])
    })
  })

  describe('what the app sees', () => {
    it('suspends and unsuspends: only the device count changes, and every call still answers 200', async () => {
      setClock(T0)
      const issued = await issue(A)
      expect(appView(await idTokenClaims(issued))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 1 })
      expect((await userinfoClaims(issued.access_token)).card_expiry).toBe(GRANT_CARD_EXPIRY)

      await toggle(issued.userCode, REASON).expect(200)
      expect((await userinfoClaims(issued.access_token)).card_expiry).toBe(GRANT_CARD_EXPIRY)
      const suspended = await refresh(A, issued.refresh_token)
      expect(appView(await idTokenClaims(suspended))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 0 })
      expect((await userinfoClaims(suspended.access_token)).card_expiry).toBe(GRANT_CARD_EXPIRY)

      await toggle(issued.userCode, REASON).expect(200)
      const restored = await refresh(A, suspended.refresh_token)
      expect(appView(await idTokenClaims(restored))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 1 })
      expect((await userinfoClaims(restored.access_token)).card_expiry).toBe(GRANT_CARD_EXPIRY)
    })

    it('sets a future expiry: card_expiry changes at once, and the count drops only when that time passes', async () => {
      setClock(T0)
      const issued = await issue(A)
      const expiry = minutesFrom(T0, 30)
      const sent = await setExpiry(issued.userCode, { expiryDate: iso(expiry) })
      expect(sent.body).toEqual({ expiryDate: '2030-06-15T02:00:00Z' })

      expect((await userinfoClaims(issued.access_token)).card_expiry).toBe('June 15, 2030')
      const before = await refresh(A, issued.refresh_token)
      const beforeClaims = await idTokenClaims(before)
      expect(appView(beforeClaims)).toEqual({ ...AUTHORIZED, bcsc_devices_count: 1 })
      expect((await userinfoClaims(before.access_token)).card_expiry).toBe('June 15, 2030')

      setClock(minutesFrom(T0, 45))
      expect((await userinfoClaims(before.access_token)).card_expiry).toBe('June 15, 2030')
      const after = await refresh(A, before.refresh_token)
      expect(appView(await idTokenClaims(after))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 0 })
      expect((await userinfoClaims(after.access_token)).card_expiry).toBe('June 15, 2030')
    })

    it('counts the device of a grant that has ended when no expiry was set', async () => {
      setClock(T0)
      await issue(A)

      setClock('2036-01-01T00:00:00Z')
      const other = await issue(B)
      expect(appView(await idTokenClaims(other, B))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 2 })
    })

    it('sets a past expiry: the id_token reports the expiry event, stamped with the time of the call', async () => {
      setClock(T0)
      const issued = await issue(A)

      setClock(new Date('2030-06-15T01:40:00.750Z'))
      expect((await setExpiry(issued.userCode, { expiryDate: '2030-06-15T00:00:00Z' })).status).toBe(200)

      expect((await userinfoClaims(issued.access_token)).card_expiry).toBe('June 15, 2030')
      setClock('2030-06-15T01:45:00Z')
      const expired = await refresh(A, issued.refresh_token)
      expect(appView(await idTokenClaims(expired))).toEqual({
        bcsc_event: 'Expire',
        bcsc_reason: 'Expired by System',
        bcsc_status_date: 1907718000,
        bcsc_devices_count: 0,
      })
      expect((await userinfoClaims(expired.access_token)).card_expiry).toBe('June 15, 2030')

      setClock('2030-06-15T02:10:00Z')
      const again = await refresh(A, expired.refresh_token)
      expect((await idTokenClaims(again)).bcsc_status_date).toBe(1907718000)
    })

    it('completes an email verification: userinfo carries the address, and device authorization returns it masked', async () => {
      const registration = await authorize(A, VELMA)
      expect(
        (
          (
            await request(server).post(path(discovery.device_authorization_endpoint)).type('form').send({
              client_id: A,
              card_serial_number: VELMA.csn,
              birth_date: VELMA.birthdate,
            })
          ).body as { verified_email?: string }
        ).verified_email
      ).toBeUndefined()
      await addEmail(registration)
      expectEmpty(
        await complete(`${registration.userCode.slice(0, 4)}-${registration.userCode.slice(4)}`.toLowerCase(), {
          expectedEmailAddress: VELMA_ADDRESS,
        }),
        204
      )
      await approve(registration.userCode)
      const issued = await exchange(A, registration)

      const claims = await userinfoClaims(issued.access_token)
      expect(claims).toMatchObject({ email: VELMA_ADDRESS, email_verified: true })
      const next = await request(server)
        .post(path(discovery.device_authorization_endpoint))
        .type('form')
        .send({ client_id: A, card_serial_number: VELMA.csn, birth_date: VELMA.birthdate })
        .expect(200)
      expect((next.body as { verified_email?: string }).verified_email).toBe(VELMA_MASKED)
    })

    it('keeps a completed address on the registration: another client of the persona sees none, and the persona is unchanged', async () => {
      const a = await authorize(A, VELMA)
      await addEmail(a)
      expectEmpty(await complete(a.userCode, { expectedEmailAddress: VELMA_ADDRESS }), 204)

      const b = await authorize(B, VELMA)
      const masked = (clientId: string) =>
        request(server)
          .post(path(discovery.device_authorization_endpoint))
          .type('form')
          .send({ client_id: clientId, card_serial_number: VELMA.csn, birth_date: VELMA.birthdate })
          .expect(200)
      expect((await masked(A)).body).toHaveProperty('verified_email', VELMA_MASKED)
      expect((await masked(B)).body).not.toHaveProperty('verified_email')

      await approve(a.userCode)
      await approve(b.userCode)
      const issuedA = await exchange(A, a)
      const issuedB = await exchange(B, b)
      expect(await userinfoClaims(issuedA.access_token)).toMatchObject({ email: VELMA_ADDRESS, email_verified: true })
      const claimsB = await userinfoClaims(issuedB.access_token, B)
      expect(claimsB).not.toHaveProperty('email')
      expect(claimsB).not.toHaveProperty('email_verified')
      expect(app.get(IdentityStore).get('velma')?.verifiedEmail).toBeUndefined()
    })

    it('keeps an address confirmed with the app code per client: each userinfo carries only its own', async () => {
      const a = await authorize(A, VELMA)
      const b = await authorize(B, VELMA)
      const idA = ((await addEmail(a, 'velma.a@example.test')).body as { email_address_id: number }).email_address_id
      const idB = ((await addEmail(b, 'velma.b@example.test', B)).body as { email_address_id: number }).email_address_id
      expect((await confirmEmail(a, idA)).status).toBe(200)
      expect((await confirmEmail(b, idB, B)).status).toBe(200)
      await approve(a.userCode)
      await approve(b.userCode)

      expect(await userinfoClaims((await exchange(A, a)).access_token)).toMatchObject({ email: 'velma.a@example.test' })
      expect(await userinfoClaims((await exchange(B, b)).access_token, B)).toMatchObject({
        email: 'velma.b@example.test',
      })
    })

    it('keeps the state for every grant of the client, through a key rotation and a later registration', async () => {
      setClock(T0)
      const first = await issue(A)
      const second = await issue(A)
      await setExpiry(first.userCode, { expiryDate: iso(minutesFrom(T0, 90)) }).expect(200)
      for (const grant of [first, second]) {
        expect((await userinfoClaims(grant.access_token)).card_expiry).toBe('June 15, 2030')
      }

      // A different RSA key pair, so a rotation that ignored the new key would fail to decrypt below.
      const rotated = await request(server)
        .put(`${path(discovery.registration_endpoint)}/${A}`)
        .set('Authorization', `Bearer rat-${A}`)
        .send({ jwks: { keys: [androidShapedJwk(DEVICE_KEY_B, 'device-key-a-rotated')] } })
      expect(rotated.status).toBe(200)
      const third = await issue(A)
      expect((await userinfoClaims(third.access_token, B)).card_expiry).toBe('June 15, 2030')
      expect((await userinfoClaims(first.access_token, B)).card_expiry).toBe('June 15, 2030')
      const raw = await request(server)
        .get(path(discovery.userinfo_endpoint))
        .set('Authorization', `Bearer ${first.access_token}`)
        .buffer(true)
      expect(() => decryptJwe(raw.text, privateKeys[A])).toThrow()
    })

    it('keeps one client from changing another, and starts a reset client Activated', async () => {
      setClock(T0)
      const shaggy = await issue(A, SHAGGY)
      const velma = await issue(B, VELMA)
      let velmaToken: TokenBody = velma
      const expectVelmaUnchanged = async () => {
        velmaToken = await refresh(B, velmaToken.refresh_token)
        expect(appView(await idTokenClaims(velmaToken, B))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 1 })
        expect((await userinfoClaims(velmaToken.access_token, B)).card_expiry).toBe(GRANT_CARD_EXPIRY)
      }

      await toggle(shaggy.userCode, REASON).expect(200)
      await expectVelmaUnchanged()
      expectEmpty(await setExpiry(shaggy.userCode, { expiryDate: '2020-01-01T00:00:00Z' }), 400)
      await expectVelmaUnchanged()
      const stillSuspended = await refresh(A, shaggy.refresh_token)
      expect((await idTokenClaims(stillSuspended)).bcsc_devices_count).toBe(0)

      await toggle(shaggy.userCode, REASON).expect(200)
      await expectVelmaUnchanged()
      await setExpiry(shaggy.userCode, { expiryDate: '2020-01-01T00:00:00Z' }).expect(200)
      await expectVelmaUnchanged()
      const expired = await refresh(A, stillSuspended.refresh_token)
      expect(appView(await idTokenClaims(expired))).toMatchObject({ bcsc_event: 'Expire', bcsc_devices_count: 0 })
      expect((await userinfoClaims(expired.access_token)).card_expiry).toBe('January 1, 2020')

      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)
      expect(app.get(ClientStore).get(A)).toBeUndefined()
      expectEmpty(await toggle(shaggy.userCode, REASON), 400)
      register(A)
      const reborn = await issue(A, SHAGGY)
      expect(appView(await idTokenClaims(reborn))).toEqual({ ...AUTHORIZED, bcsc_devices_count: 1 })
      expect((await userinfoClaims(reborn.access_token)).card_expiry).toBe(GRANT_CARD_EXPIRY)
      await expectVelmaUnchanged()
    })
  })
})
