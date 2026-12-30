import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT, UnsecuredJWT } from 'jose'
import request from 'supertest'

import { AppConfig } from '../src/config/app-config.js'
import { DEVICE_KEY_A } from './crypto/device-keys.js'
import { type Client, Driver, enroll, PERSONAS } from './drift/journey.js'
import { createTestApp } from './support/app.js'

const ASSERTION_PATH = '/cardtap/v3/mobile/assertion'
const pairingsPath = (clientId: string) => `/cardtap/v3/devices/${clientId}/pairings`
const T0 = new Date('2030-06-15T01:30:00Z')
const ACCESS_TOKEN_SECONDS = 3600

const deviceKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

// What the app's PairingCodeLoginClientMetadata (usePairingApi.tsx) types, written out from it.
const APP_FIELDS = [
  'transaction_id',
  'client_ref_id',
  'client_name',
  'client_uri',
  'initiate_login_uri',
  'policy_uri',
  'application_type',
  'usage_date',
]
type LoginBody = Record<string, unknown>
type Entry = { method: string; route: string; path: string; status: number | null; scenario: string | null }

// The app's formatIasAxiosResponseError reads a code only when both are strings.
const hasErrorPair = (body: unknown): boolean => {
  const { error, error_description } = (body ?? {}) as { error?: unknown; error_description?: unknown }
  return typeof error === 'string' && typeof error_description === 'string'
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

describe('cardtap pairing (e2e)', () => {
  let app: NestExpressApplication
  let overrideApp: NestExpressApplication
  let driver: Driver
  let overrideDriver: Driver
  let alpha: Client
  let bravo: Client
  let hostBase: string

  const http = (target = app) => request(target.getHttpServer())

  const issuer = () => `${hostBase}/device/`

  const assertionFor = (client: Client, claims: Record<string, unknown> = {}) =>
    new SignJWT({
      iss: client.clientId,
      aud: issuer(),
      iat: Math.floor(Date.now() / 1000),
      challenge_source: 'remote_pairing_code',
      apns_token: '',
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(deviceKey)

  const issueFor = async (client: Client, target = app): Promise<string> => {
    const res = await http(target).post('/__fake/pairing-codes').query({ client_id: client.clientId }).expect(201)
    return (res.body as { pairing_code: string }).pairing_code
  }

  const postAssertion = async (
    client: Client,
    assertion: string | undefined,
    { token = client.accessToken, target = app }: { token?: string | null; target?: NestExpressApplication } = {}
  ) => {
    const call = http(target).post(ASSERTION_PATH).type('form')
    return (token === null ? call : call.set(bearer(token))).send(assertion === undefined ? {} : { assertion })
  }

  const login = async (client: Client, code: string, claims: Record<string, unknown> = {}, target = app) =>
    postAssertion(client, await assertionFor(client, { challenge: code, ...claims }), { target })

  const forget = (client: Client, token: string | null = client.accessToken, target = app) => {
    const call = http(target).delete(pairingsPath(client.clientId))
    return token === null ? call : call.set(bearer(token))
  }

  const logOf = async (client: Client): Promise<Entry[]> => {
    const res = await http().get('/__fake/requests').query({ client_id: client.clientId }).expect(200)
    return (res.body as { requests: Entry[] }).requests
  }

  const setScenario = (client: Client, body: Record<string, unknown>) =>
    http()
      .put('/__fake/scenarios')
      .send({ client_id: client.clientId, ...body })

  beforeAll(async () => {
    app = await createTestApp()
    overrideApp = await createTestApp({
      customize: (builder) =>
        builder
          .overrideProvider(AppConfig)
          .useValue(AppConfig.fromEnv({ PUBLIC_BASE_URL: 'https://ias.example.test/' })),
    })
    driver = await Driver.create(app)
    overrideDriver = await Driver.create(overrideApp)
    const address = app.getHttpServer().address() as { port: number }
    hostBase = `http://127.0.0.1:${address.port}`
  })

  afterAll(async () => {
    await app.close()
    await overrideApp.close()
  })

  beforeEach(async () => {
    await http().post('/__fake/reset').expect(204)
    await http(overrideApp).post('/__fake/reset').expect(204)
    alpha = await enroll(driver, PERSONAS[0], 'alpha')
    bravo = await enroll(driver, PERSONAS[1], 'bravo')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('pairing login', () => {
    it('answers 200 JSON with every field the app types as a string, for the same service the metadata lists', async () => {
      const code = await issueFor(alpha)
      const res = await login(alpha, code)

      expect(res.status).toBe(200)
      expect(res.type).toBe('application/json')
      const body = res.body as LoginBody
      for (const field of APP_FIELDS) expect(typeof body[field]).toBe('string')
      expect(body.usage_date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?$/)

      const metadata = await http().get('/device/clients/metadata').set(bearer(alpha.accessToken))
      const services = (metadata.body as { clients: Record<string, unknown>[] }).clients
      expect(services).toContainEqual(
        expect.objectContaining({
          client_ref_id: body.client_ref_id,
          client_name: body.client_name,
          initiate_login_uri: body.initiate_login_uri,
          policy_uri: body.policy_uri,
        })
      )
    })

    it('advertises initiate_login_uri on the request host, and on PUBLIC_BASE_URL when set', async () => {
      const onHost = await login(alpha, await issueFor(alpha))
      expect((onHost.body as LoginBody).initiate_login_uri).toBe(`${hostBase}/login/initiate`)

      const overridden = await enroll(overrideDriver, PERSONAS[0], 'overridden')
      const code = await issueFor(overridden, overrideApp)
      const res = await login(overridden, code, {}, overrideApp)
      expect((res.body as LoginBody).initiate_login_uri).toBe('https://ias.example.test/login/initiate')
    })

    it('accepts a lower-case code, which is the fake own behaviour', async () => {
      const code = await issueFor(alpha)
      const res = await login(alpha, code.toLowerCase())
      expect(res.status).toBe(200)
    })

    it('spends the code on a successful login', async () => {
      const code = await issueFor(alpha)
      expect((await login(alpha, code)).status).toBe(200)
      expect((await login(alpha, code)).status).toBe(404)
    })

    it('lets another client redeem a code, as a code is not bound to a device', async () => {
      const code = await issueFor(alpha)
      expect((await login(bravo, code)).status).toBe(200)
    })

    describe('redirect_uri', () => {
      it('is sent for local_app_switch, on the request host and on PUBLIC_BASE_URL when set', async () => {
        const onHost = await login(alpha, await issueFor(alpha), { challenge_source: 'local_app_switch' })
        expect((onHost.body as LoginBody).redirect_uri).toBe(`${hostBase}/login/entry`)

        const overridden = await enroll(overrideDriver, PERSONAS[0], 'overridden')
        const code = await issueFor(overridden, overrideApp)
        const res = await login(overridden, code, { challenge_source: 'local_app_switch' }, overrideApp)
        expect((res.body as LoginBody).redirect_uri).toBe('https://ias.example.test/login/entry')
      })

      it.each(['remote_pairing_code', 'push_notification'])('is not sent for %s', async (source) => {
        const res = await login(alpha, await issueFor(alpha), { challenge_source: source })
        expect(res.status).toBe(200)
        expect(res.body).not.toHaveProperty('redirect_uri')
      })
    })
  })

  describe('errors', () => {
    const spent = async () => {
      const code = await issueFor(alpha)
      await login(alpha, code)
      return code
    }

    it.each([
      ['an unknown code', () => Promise.resolve('ZZZZZZ')],
      ['a spent code', () => spent()],
    ])('answers %s with an empty 404 the app reads as not_found', async (_name, codeFor) => {
      const code = await codeFor()
      const res = await login(alpha, code)

      expect(res.status).toBe(404)
      expect(res.text).toBe('')
      expect(hasErrorPair(res.body)).toBe(false)
      expect((await logOf(alpha))[0]).toMatchObject({
        route: 'login_assertion',
        path: ASSERTION_PATH,
        status: 404,
        scenario: null,
      })
    })

    it.each([
      ['no bearer', null],
      ['an unknown bearer', 'not-a-token'],
    ])('answers 401 with an empty body for %s and keeps the code', async (_name, token) => {
      const code = await issueFor(alpha)
      const res = await postAssertion(alpha, await assertionFor(alpha, { challenge: code }), { token })

      expect(res.status).toBe(401)
      expect(res.text).toBe('')
      expect((await login(alpha, code)).status).toBe(200)
    })

    it.each([
      ['no assertion', undefined],
      ['an empty assertion', ''],
      ['an assertion that is not a JWT', 'not.a.jwt'],
    ])('answers 400 for %s', async (_name, assertion) => {
      const res = await postAssertion(alpha, assertion)
      expect(res.status).toBe(400)
      expect(res.text).toBe('')
    })

    it('answers 401 for an assertion without a challenge', async () => {
      const res = await postAssertion(alpha, new UnsecuredJWT({ iss: alpha.clientId }).encode())
      expect(res.status).toBe(401)
    })
  })

  describe('faults', () => {
    it('shows the unsupported-OS alert path across a real token refresh', async () => {
      const codeAlpha = await issueFor(alpha)
      const codeBravo = await issueFor(bravo)
      const set = await setScenario(alpha, {
        route: 'login_assertion',
        fault: 'pairing_unsupported_os',
        lifetime: { calls: 2 },
      })
      expect(set.status).toBe(200)
      const assertion = await assertionFor(alpha, { challenge: codeAlpha })

      const first = await postAssertion(alpha, assertion)
      expect(first.status).toBe(401)
      expect(first.body).toEqual({ errorMessage: 'unsupported OS' })
      // The app's unsupportedOsOnAssertionErrorPolicy: the lower-cased errorMessage holds the marker, with no error pair.
      expect((first.body as { errorMessage: string }).errorMessage.toLowerCase()).toContain('unsupported os')
      expect(hasErrorPair(first.body)).toBe(false)

      expect((await login(bravo, codeBravo)).status).toBe(200)
      expect((await logOf(bravo))[0]).toMatchObject({ route: 'login_assertion', status: 200, scenario: null })

      await driver.refresh(alpha)
      const replay = await postAssertion(alpha, assertion)
      expect(replay.status).toBe(401)
      expect(replay.body).toEqual({ errorMessage: 'unsupported OS' })

      const entries = (await logOf(alpha)).slice(0, 3)
      expect(entries.map(({ route, status }) => [route, status])).toEqual([
        ['login_assertion', 401],
        ['token', 200],
        ['login_assertion', 401],
      ])
      expect(entries[0].scenario).not.toBeNull()
      expect(entries[2].scenario).toBe(entries[0].scenario)

      expect((await postAssertion(alpha, assertion)).status).toBe(200)
    })

    it.each([
      'invalid_pairing_code',
      'login_remembered_device_invalid_pairing_code',
      'login_same_device_invalid_pairing_code',
      'login_server_error',
      'login_parse_uri',
    ])('sends %s once as a 400 with its name as the code', async (name) => {
      const code = await issueFor(alpha)
      expect((await setScenario(alpha, { route: 'login_assertion', fault: name, lifetime: 'once' })).status).toBe(200)

      const faulted = await login(alpha, code)
      expect(faulted.status).toBe(400)
      expect(faulted.body).toEqual({ error: name, error_description: `Fault catalogue entry: ${name}` })

      expect((await login(alpha, code)).status).toBe(200)

      const wrongRoute = await setScenario(alpha, { route: 'token', fault: name, lifetime: 'once' })
      expect(wrongRoute.status).toBe(400)
    })
  })

  describe('pairing-code control endpoint', () => {
    it('issues a distinct user-friendly code each time, for the service the login then answers', async () => {
      const first = await http().post('/__fake/pairing-codes').query({ client_id: alpha.clientId })
      const second = await http().post('/__fake/pairing-codes').query({ client_id: alpha.clientId })

      const issued = [first, second].map((res) => {
        expect(res.status).toBe(201)
        const body = res.body as { pairing_code: string; client_ref_id: string; client_name: string }
        expect(body.pairing_code).toMatch(/^[A-HJ-NP-Z]{6}$/)
        return body
      })
      expect(issued[1].pairing_code).not.toBe(issued[0].pairing_code)
      expect(issued[0].client_name).toBe('Sample Service Alpha')

      const redeemed = await login(alpha, issued[0].pairing_code)
      expect(redeemed.status).toBe(200)
      expect((redeemed.body as LoginBody).client_ref_id).toBe(issued[0].client_ref_id)
    })

    it('resolves a usercode, dashed and lower case, to its client', async () => {
      const dashed = `${alpha.userCode.slice(0, 4)}-${alpha.userCode.slice(4)}`.toLowerCase()
      const issueByUsercode = async () => {
        const res = await http().post('/__fake/pairing-codes').query({ usercode: dashed })
        expect(res.status).toBe(201)
        return (res.body as { pairing_code: string }).pairing_code
      }
      const redeemed = await issueByUsercode()
      const kept = await issueByUsercode()

      expect((await login(bravo, redeemed)).status).toBe(200)
      await http().post('/__fake/reset').query({ client_id: alpha.clientId }).expect(204)
      expect((await login(bravo, kept)).status).toBe(404)
    })

    it.each([
      ['no selector', {}],
      ['two selectors', { client_id: 'a', usercode: 'b' }],
      ['an unknown key', { client: 'a' }],
    ])('answers 400 for %s', async (_name, query) => {
      expect((await http().post('/__fake/pairing-codes').query(query)).status).toBe(400)
    })

    it('answers 404 unknown_usercode for a usercode no device code carries', async () => {
      const res = await http().post('/__fake/pairing-codes').query({ usercode: 'ZZZZZZZZ' })
      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: 'unknown_usercode' })
    })

    it('is in no request-log bucket', async () => {
      await issueFor(alpha)
      const attributed = await logOf(alpha)
      const unattributed = await http().get('/__fake/requests').query({ unattributed: 'true' })
      const paths = [...attributed, ...(unattributed.body as { requests: Entry[] }).requests].map(({ path }) => path)
      expect(paths).not.toContain('/__fake/pairing-codes')
    })
  })

  describe('reset', () => {
    it('drops only the reset client codes', async () => {
      const codeAlpha = await issueFor(alpha)
      const codeBravo = await issueFor(bravo)
      await http().post('/__fake/reset').query({ client_id: alpha.clientId }).expect(204)

      expect((await login(bravo, codeAlpha)).status).toBe(404)
      expect((await login(bravo, codeBravo)).status).toBe(200)
    })

    it('drops every code on a full reset', async () => {
      const code = await issueFor(alpha)
      await http().post('/__fake/reset').expect(204)
      const reenrolled = await enroll(driver, PERSONAS[0], 'reenrolled')

      expect((await login(reenrolled, code)).status).toBe(404)
    })

    it('drops a client codes when its registration is deleted', async () => {
      const codeAlpha = await issueFor(alpha)
      const codeBravo = await issueFor(bravo)
      await http().delete(`/device/register/${alpha.clientId}`).set(bearer(alpha.registrationToken)).expect(204)

      expect((await login(bravo, codeAlpha)).status).toBe(404)
      expect((await login(bravo, codeBravo)).status).toBe(200)
    })
  })

  describe('forget pairings', () => {
    it('answers 200 with an empty body for a live bearer, and leaves an unredeemed code usable', async () => {
      const code = await issueFor(alpha)
      const res = await forget(alpha)

      expect(res.status).toBe(200)
      expect(res.text).toBe('')
      expect((await login(alpha, code)).status).toBe(200)
    })

    it.each([
      ['no bearer', null],
      ['an unknown bearer', 'not-a-token'],
    ])('answers 401 for %s', async (_name, token) => {
      const res = await forget(alpha, token)
      expect(res.status).toBe(401)
    })
  })

  describe('expired bearers', () => {
    it('refuses a bearer at its exact expiry, and a refresh restores the login the failed call kept', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(T0)
      const fresh = await enroll(driver, PERSONAS[2], 'timed')
      const code = await issueFor(fresh)
      const assertion = await assertionFor(fresh, { challenge: code })

      vi.setSystemTime(new Date(T0.getTime() + (ACCESS_TOKEN_SECONDS - 1) * 1000))
      expect((await forget(fresh)).status).toBe(200)

      vi.setSystemTime(new Date(T0.getTime() + ACCESS_TOKEN_SECONDS * 1000))
      const expiredLogin = await postAssertion(fresh, assertion)
      const expiredForget = await forget(fresh)
      expect([expiredLogin.status, expiredLogin.text]).toEqual([401, ''])
      expect([expiredForget.status, expiredForget.text]).toEqual([401, ''])

      await driver.refresh(fresh)
      expect((await postAssertion(fresh, assertion)).status).toBe(200)
    })
  })

  describe('attribution', () => {
    it('logs both routes against the client, with their path and status', async () => {
      await login(alpha, await issueFor(alpha))
      await forget(alpha)

      const entries = await logOf(alpha)
      expect(entries).toContainEqual(
        expect.objectContaining({ route: 'login_assertion', method: 'POST', path: ASSERTION_PATH, status: 200 })
      )
      expect(entries).toContainEqual(
        expect.objectContaining({
          route: 'cardtap_pairings_delete',
          method: 'DELETE',
          path: pairingsPath(alpha.clientId),
          status: 200,
        })
      )
    })
  })
})
