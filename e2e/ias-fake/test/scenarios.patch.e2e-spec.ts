import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { violations } from './drift/schemas.js'
import { createTestApp } from './support/app.js'
import { spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const A = 'client-a'
const B = 'client-b'
const DEFAULT_EXPIRES_IN = 604800
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const PATCH_ROUTES = 'barcodes, device_authorization, evidence_verification_submit'
// The app renders "Requests are usually reviewed {{turnaround}}." around this value (SuccessfullySentScreen.tsx).
const TURNAROUND = 'within 2 business days'

const SIT_REGULAR_SERVICE_PERIODS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].map((day) => ({
  start_day: day,
  end_day: day,
  start_time: '07:30',
  end_time: '17:00',
}))

type AppResponse = {
  device_code: string
  user_code: string
  expires_in: number
  video_service_hours?: { time_zone: string; regular_service_periods: unknown[] }
}
type Created = { id: string; sha256: string }
type View = { id: string; route: string; remaining: number | null }
type Entry = { route: string; status: number | null; scenario: string | null }
type ErrorBody = { error: string; error_description: string }
type Registration = { deviceCode: string; userCode: string; bearer: string }

const patch = (merge: Record<string, unknown>) => ({ kind: 'patch', merge })

describe('patch faults (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: { device_authorization_endpoint: string; evidence_endpoint: string; barcodes_endpoint: string }

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as typeof discovery
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  afterAll(async () => {
    await app.close()
  })

  const put = (body: unknown) =>
    request(server)
      .put('/__fake/scenarios')
      .send(body as object)
  const setScenario = async (body: unknown) => (await put(body).expect(200)).body as View
  const listScenarios = async () =>
    ((await request(server).get('/__fake/scenarios')).body as { scenarios: View[] }).scenarios
  const requestLog = async (clientId: string) =>
    ((await request(server).get(`/__fake/requests?client_id=${clientId}`)).body as { requests: Entry[] }).requests

  const lookup = (clientId: string, person = SHAGGY) =>
    request(server)
      .post(new URL(discovery.device_authorization_endpoint).pathname)
      .type('form')
      .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })

  const registerClient = (clientId: string) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, `kid-${clientId}`)] },
      createdAt: new Date(),
    })

  const register = async (clientId: string, person = VELMA): Promise<Registration> => {
    const { device_code: deviceCode, user_code: userCode } = (await lookup(clientId, person).expect(200))
      .body as AppResponse
    const bearer = await new SignJWT({ client_id: clientId, device_code: deviceCode })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(privateKey)
    return { deviceCode, userCode, bearer }
  }

  const approve = (userCode: string) =>
    request(server)
      .post(`${spec.servers[0].url}/verifications/${userCode}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)

  const evidenceCall = (method: 'get' | 'post' | 'put', path: string, registration: Registration) =>
    request(server)
      [method](`${new URL(discovery.evidence_endpoint).pathname}${path}`)
      .set('Authorization', `Bearer ${registration.bearer}`)

  const createVerification = async (registration: Registration) =>
    (
      await evidenceCall('post', '/v1/verifications', registration)
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('null')
        .expect(201)
    ).body as Created

  const submit = (registration: Registration, created: Created) =>
    evidenceCall('put', `/v1/verifications/${created.id}`, registration).send({
      upload_uris: ['https://example.test/u/1'],
      sha256: created.sha256,
    })

  describe('device authorization', () => {
    it('shortens expires_in, keeps the stored device code, and the token endpoint still accepts it', async () => {
      registerClient(A)
      await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ expires_in: 60 }),
        lifetime: 'once',
      })

      const before = Date.now()
      const res = await lookup(A)
      const after = Date.now()
      const body = res.body as AppResponse

      expect(res.status).toBe(200)
      expect(violations('DeviceAuthorizationResponse', body)).toEqual([])
      expect(body.expires_in).toBe(60)
      // A patch changes the response only: the stored deadline is still the handler's seven days.
      const expiresAt = app.get(DeviceCodeStore).get(body.device_code)?.expiresAt.getTime() ?? 0
      expect(expiresAt).toBeGreaterThanOrEqual(before + DEFAULT_EXPIRES_IN * 1000)
      expect(expiresAt).toBeLessThanOrEqual(after + DEFAULT_EXPIRES_IN * 1000)

      await approve(body.user_code)
      const tokenPath = new URL(
        ((await request(server).get(DISCOVERY)).body as { token_endpoint: string }).token_endpoint
      ).pathname
      const tokens = await request(server)
        .post(tokenPath)
        .type('form')
        .send({ client_id: A, grant_type: DEVICE_CODE_GRANT, device_code: body.device_code })
        .expect(200)
      expect(violations('TokenResponse', tokens.body)).toEqual([])
    })

    it('merges nested objects, keeps the siblings, and leaves the next call unpatched', async () => {
      await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ video_service_hours: { time_zone: 'America/Toronto' } }),
        lifetime: 'once',
      })

      const patched = (await lookup(A).expect(200)).body as AppResponse
      expect(patched.video_service_hours?.time_zone).toBe('America/Toronto')
      expect(patched.video_service_hours?.regular_service_periods).toEqual(SIT_REGULAR_SERVICE_PERIODS)

      const next = (await lookup(A).expect(200)).body as AppResponse
      expect(next.video_service_hours?.time_zone).toBe('America/Vancouver')
      expect(next.video_service_hours?.regular_service_periods).toEqual(SIT_REGULAR_SERVICE_PERIODS)
    })

    it('keeps the status, the content type and a real-clock Date', async () => {
      const plain = await lookup(A)
      await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ expires_in: 60 }),
        lifetime: 'once',
      })
      const patched = await lookup(A)

      expect(patched.status).toBe(plain.status)
      expect(patched.headers['content-type']).toBe(plain.headers['content-type'])
      expect(Math.abs(Date.now() - new Date(patched.headers.date).getTime())).toBeLessThan(5000)
    })

    it('treats an empty merge as a no-op that still consumes the step', async () => {
      await setScenario({ route: 'device_authorization', client_id: A, fault: patch({}), lifetime: 'once' })

      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
      expect(await listScenarios()).toEqual([])
    })

    it('answers the barcode lookup with the patch beside the generated codes', async () => {
      await setScenario({ route: 'barcodes', client_id: A, fault: patch({ expires_in: 60 }), lifetime: 'once' })
      const cardBack = {
        barcodes: [
          { type: 'CODE_128', value: SHAGGY.csn },
          { type: 'PDF_417', birthdate: SHAGGY.birthdate },
        ],
      }

      const res = await request(server)
        .post(`${new URL(discovery.barcodes_endpoint).pathname}/${A}`)
        .send(cardBack)
      const body = res.body as AppResponse

      expect(res.status).toBe(200)
      expect(violations('DeviceAuthorizationResponse', body)).toEqual([])
      expect(body.expires_in).toBe(60)
      expect(body.device_code).toEqual(expect.any(String))
      expect(body.user_code).toMatch(/^[A-Z]{8}$/)
    })
  })

  describe('evidence submit', () => {
    it('sends expiry_extended_by beside the real body, on every call of a sticky usercode scenario', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      await setScenario({
        route: 'evidence_verification_submit',
        usercode: registration.userCode,
        fault: patch({ expiry_extended_by: 86400 }),
        lifetime: 'sticky',
      })

      for (const attempt of [1, 2]) {
        const res = await submit(registration, created)
        const body = res.body as Record<string, unknown>
        expect(res.status, `submit ${attempt}`).toBe(200)
        expect(violations('VerificationSubmitResponseData', body)).toEqual([])
        expect(body).toEqual({
          id: created.id,
          status: 'pending',
          avg_turnaround_time_message: TURNAROUND,
          expiry_extended_by: 86400,
        })
      }

      const status = await evidenceCall('get', `/v1/verifications/${created.id}`, registration).expect(200)
      expect(status.body).not.toHaveProperty('expiry_extended_by')
    })
  })

  describe('targeting, lifetimes and logging', () => {
    it('leaves another client alone, and a client-scoped once is consumed by the target only', async () => {
      await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ expires_in: 60 }),
        lifetime: 'once',
      })

      expect(((await lookup(B).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(60)
      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
    })

    it('applies a global scenario to every client', async () => {
      await setScenario({
        route: 'device_authorization',
        global: true,
        fault: patch({ expires_in: 60 }),
        lifetime: { calls: 2 },
      })

      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(60)
      expect(((await lookup(B).expect(200)).body as AppResponse).expires_in).toBe(60)
      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
    })

    it('runs a sequence of a patch then a pass', async () => {
      const scenario = await setScenario({
        route: 'device_authorization',
        client_id: A,
        sequence: [patch({ expires_in: 60 }), 'pass'],
      })
      expect(scenario.remaining).toBe(2)

      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(60)
      expect(await listScenarios()).toMatchObject([{ id: scenario.id, remaining: 1 }])

      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
      expect(await listScenarios()).toEqual([])
    })

    it('logs the patched call with the scenario id that PUT returned', async () => {
      const scenario = await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ expires_in: 60 }),
        lifetime: 'once',
      })
      await lookup(A).expect(200)

      expect(await requestLog(A)).toMatchObject([{ route: 'device_authorization', status: 200, scenario: scenario.id }])
    })

    it('sends a handler error unpatched and still consumes the step', async () => {
      await setScenario({
        route: 'device_authorization',
        client_id: A,
        fault: patch({ expires_in: 60 }),
        lifetime: 'once',
      })

      const failed = await lookup(A, { csn: 'C00000000', birthdate: SHAGGY.birthdate })
      expect(failed.status).toBe(400)
      expect(failed.body as ErrorBody).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
      expect(((await lookup(A).expect(200)).body as AppResponse).expires_in).toBe(DEFAULT_EXPIRES_IN)
    })
  })

  describe('a route it cannot apply to', () => {
    it.each(['token', 'userinfo', 'register', 'jwks', 'discovery', 'evidence_verification_status'])(
      'answers 400 on %s when the scenario is set and stores nothing',
      async (route) => {
        const res = await put({ route, client_id: A, fault: patch({ a: 1 }), lifetime: 'once' })

        expect(res.status).toBe(400)
        expect(res.body as ErrorBody).toEqual({
          error: 'invalid_request',
          error_description: `fault patch is not for route ${route} (routes: ${PATCH_ROUTES})`,
        })
        expect(await listScenarios()).toEqual([])
      }
    )

    it('keeps the earlier scenario when a patch is refused', async () => {
      const earlier = await setScenario({ route: 'token', client_id: A, fault: { status: 503 }, lifetime: 'once' })

      await put({ route: 'token', client_id: A, fault: patch({ a: 1 }), lifetime: 'once' }).expect(400)

      expect((await listScenarios()).map(({ id }) => id)).toEqual([earlier.id])
    })
  })
})
