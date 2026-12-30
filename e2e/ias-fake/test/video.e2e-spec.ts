import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { AppConfig } from '../src/config/app-config.js'
import { DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const A = 'client-a'
const B = 'client-b'
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const MAX_SAFE = '9007199254740991'

type Discovery = { video_call_endpoint: string }
type Session = Record<string, unknown> & { session_id: number; destination_host: string }
type Call = Record<string, unknown> & { call_id: number; session_id: number }
type Destination = { destination_name: string; destination_priority: number }
type Hours = {
  time_zone: string
  regular_service_periods: Record<string, string>[]
  service_unavailable_periods: unknown[]
}
type Entry = { route: string; status: number | null }

const SESSION_KEYS = [
  'client_id',
  'device_code',
  'session_id',
  'destination_host',
  'room_name',
  'room_alias',
  'guest_pin',
  'queue_position',
  'status',
  'status_date',
  'created_date',
]
const CALL_KEYS = ['call_id', 'session_id', 'client_call_id', 'status', 'status_date']

// Hand-written from the app's isCurrentTimeWithinServiceHours: empty regular periods mean closed.
const CLOSED_HOURS = { time_zone: 'America/Vancouver', regular_service_periods: [], service_unavailable_periods: [] }

const REAL_DESTINATIONS = [
  { destination_name: 'Default Priority Queue Destination', destination_priority: 3 },
  { destination_name: 'Test Harness Queue Destination', destination_priority: 2 },
]

describe('video (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let video: string

  beforeAll(async () => {
    // An explicit empty config, so a PUBLIC_BASE_URL in the shell cannot change the request-host assertions.
    app = await createTestApp({
      customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({})),
    })
    server = app.getHttpServer()
    const discovery = (await request(server).get(DISCOVERY)).body as Discovery
    video = new URL(discovery.video_call_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  // The app's pre-verification JWT carries these two claims (createPreVerificationJWT in useEvidenceApi.tsx).
  const bearerFor = (clientId: string) =>
    new SignJWT({ client_id: clientId, device_code: `device-code-${clientId}` })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(privateKey)

  const withBearer = async (test: request.Test, clientId?: string) =>
    clientId === undefined ? test : test.set('Authorization', `Bearer ${await bearerFor(clientId)}`)

  const sessionBody = (clientId = A) => ({ client_id: clientId, device_code: `device-code-${clientId}` })
  const callBody = { session_id: '1', client_call_id: 'call-1', status: 'call_ringing' }

  const createSession = async (clientId?: string, body: unknown = sessionBody(clientId)) =>
    withBearer(
      request(server)
        .post(`${video}/v2/sessions`)
        .send(body as object),
      clientId
    )
  const updateSession = async (id: string, clientId?: string, body: unknown = { status: 'session_failed' }) =>
    withBearer(
      request(server)
        .put(`${video}/v2/sessions/${id}`)
        .send(body as object),
      clientId
    )
  const deleteSession = async (id: string, clientId?: string) =>
    withBearer(request(server).delete(`${video}/v2/sessions/${id}`), clientId)
  const createCall = async (id: string, clientId?: string, body: unknown = callBody) =>
    withBearer(
      request(server)
        .post(`${video}/v2/sessions/${id}/calls`)
        .send(body as object),
      clientId
    )
  const updateCall = async (id: string, callId: string, clientId?: string, body: unknown = { status: 'call_ended' }) =>
    withBearer(
      request(server)
        .put(`${video}/v2/sessions/${id}/calls/${callId}`)
        .send(body as object),
      clientId
    )
  const getDestinations = async (clientId?: string) =>
    withBearer(request(server).get(`${video}/v2/destinations`), clientId)
  const getHours = async (clientId?: string) => withBearer(request(server).get(`${video}/v2/service_hours`), clientId)

  const setScenario = (scenario: object) => request(server).put('/__fake/scenarios').send(scenario).expect(200)
  const log = async (query: string) =>
    ((await request(server).get(`/__fake/requests?${query}`)).body as { requests: Entry[] }).requests

  describe('success responses', () => {
    it('serves the API under the path discovery advertises', async () => {
      const res = await request(server).get(`${video}/v2/destinations`)
      expect(res.status).toBe(200)
    })

    it('answers destinations without auth: Default (3) then Test Harness (2)', async () => {
      const res = await getDestinations()
      expect(res.status).toBe(200)
      expect(res.body as Destination[]).toEqual(REAL_DESTINATIONS)
    })

    it('answers service hours without auth: every day from 00:00 to 23:59 in America/Vancouver', async () => {
      const res = await getHours()
      expect(res.status).toBe(200)
      expect(res.body as Hours).toEqual({
        time_zone: 'America/Vancouver',
        regular_service_periods: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map(
          (day) => ({ start_day: day, end_day: day, start_time: '00:00', end_time: '23:59' })
        ),
        service_unavailable_periods: [],
      })
    })

    describe('session create', () => {
      it('answers 201 with the eleven session fields, echoing client_id and device_code', async () => {
        const res = await createSession(A)
        const body = res.body as Session
        expect(res.status).toBe(201)
        expect(res.headers['content-type']).toMatch(/json/)
        expect(Object.keys(body).sort()).toEqual([...SESSION_KEYS].sort())
        expect(body).toMatchObject({
          client_id: A,
          device_code: `device-code-${A}`,
          queue_position: 1,
          status: 'session_granted',
        })
        expect(typeof body.room_name).toBe('string')
        expect(body.room_name).not.toBe('')
        expect(body.room_alias).toBe(body.room_name)
        expect(typeof body.guest_pin).toBe('string')
      })

      it('issues a distinct integer JSON number as the session id', async () => {
        const first = (await createSession(A)).body as Session
        const second = (await createSession(A)).body as Session
        expect(Number.isInteger(first.session_id)).toBe(true)
        expect(second.session_id).not.toBe(first.session_id)
      })

      it('writes both dates as equal epoch seconds near now', async () => {
        const before = Math.floor(Date.now() / 1000)
        const body = (await createSession(A)).body as Session
        const after = Math.floor(Date.now() / 1000)
        expect(body.status_date).toBe(body.created_date)
        expect(Number.isInteger(body.status_date)).toBe(true)
        expect(body.status_date as number).toBeGreaterThanOrEqual(before - 1)
        expect(body.status_date as number).toBeLessThanOrEqual(after + 1)
      })

      it('builds destination_host from the request host, with no scheme', async () => {
        const res = await request(server).post(`${video}/v2/sessions`).set('Host', '10.0.2.2:3000').send(sessionBody())
        expect((res.body as Session).destination_host).toBe('10.0.2.2:3000')
      })

      it('uses PUBLIC_BASE_URL over the request host when set', async () => {
        const override = await createTestApp({
          customize: (builder) =>
            builder
              .overrideProvider(AppConfig)
              .useValue(AppConfig.fromEnv({ PUBLIC_BASE_URL: 'https://ias.example.test/' })),
        })
        try {
          const res = await request(override.getHttpServer())
            .post('/video/v2/sessions')
            .set('Host', '10.0.2.2:3000')
            .send(sessionBody())
          expect((res.body as Session).destination_host).toBe('ias.example.test')
        } finally {
          await override.close()
        }
      })
    })

    it('answers a session update with 200 and an empty body', async () => {
      const res = await updateSession('1', A)
      expect(res.status).toBe(200)
      expect(res.text).toBe('')
    })

    it('answers a session delete with 204 and an empty body', async () => {
      const res = await deleteSession('1', A)
      expect(res.status).toBe(204)
      expect(res.text).toBe('')
    })

    describe('call create', () => {
      it('answers 201 with the five call fields', async () => {
        const res = await createCall('7', A)
        const body = res.body as Call
        expect(res.status).toBe(201)
        expect(Object.keys(body).sort()).toEqual([...CALL_KEYS].sort())
        expect(body.session_id).toBe(7)
        expect(Number.isInteger(body.call_id)).toBe(true)
        expect(body).toMatchObject({ client_call_id: 'call-1', status: 'call_ringing' })
        const now = Math.floor(Date.now() / 1000)
        expect(Number.isInteger(body.status_date)).toBe(true)
        expect(Math.abs((body.status_date as number) - now)).toBeLessThan(5)
      })

      it('writes the status in lower case', async () => {
        const res = await createCall('7', A, { ...callBody, status: 'CALL_RINGING' })
        expect((res.body as Call).status).toBe('call_ringing')
      })

      it('echoes the largest safe integer path id exactly', async () => {
        const res = await createCall(MAX_SAFE, A)
        expect((res.body as Call).session_id).toBe(Number(MAX_SAFE))
      })
    })

    it('answers call updates with 200 and an empty body each time', async () => {
      for (const status of ['call_in_call', 'call_ended']) {
        const res = await updateCall('1', 'call-1', A, { status })
        expect(res.status).toBe(200)
        expect(res.text).toBe('')
      }
    })

    it('accepts the order the app cleans up in: end the call, then delete the session', async () => {
      const session = (await createSession(A)).body as Session
      const id = String(session.session_id)
      await createCall(id, A).then((res) => expect(res.status).toBe(201))
      expect((await updateCall(id, 'call-1', A)).status).toBe(200)
      expect((await deleteSession(id, A)).status).toBe(204)
    })
  })

  describe('handler rejections', () => {
    const rejected = (res: request.Response, message: string) => {
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
    }

    it.each([
      ['no client_id', { device_code: 'd' }],
      ['a blank client_id', { client_id: '  ', device_code: 'd' }],
      ['a numeric client_id', { client_id: 5, device_code: 'd' }],
      ['an array body', []],
      ['both fields missing', {}],
    ])('refuses a session create with %s', async (_name, body) => {
      rejected(await createSession(undefined, body), 'client_id is null or empty')
    })

    it.each([
      ['no device_code', { client_id: A }],
      ['an empty device_code', { client_id: A, device_code: '' }],
    ])('refuses a session create with %s', async (_name, body) => {
      rejected(await createSession(undefined, body), 'device_code is null or empty')
    })

    it.each([
      ['no client_call_id', { status: 'call_ringing' }],
      ['a blank client_call_id', { client_call_id: ' ', status: 'call_ringing' }],
    ])('refuses a call create with %s', async (_name, body) => {
      rejected(await createCall('1', A, body), 'client_call_id is null or empty')
    })

    it.each([
      ['no status', { client_call_id: 'c' }],
      ['a blank status', { client_call_id: 'c', status: '' }],
    ])('refuses a call create with %s', async (_name, body) => {
      rejected(await createCall('1', A, body), 'status is null or empty')
    })

    it.each(['abc', '-1', '1.5', '9007199254740993'])('refuses the id %s on every id route', async (id) => {
      rejected(await updateSession(id, A), 'Bad Request')
      rejected(await deleteSession(id, A), 'Bad Request')
      rejected(await createCall(id, A), 'Bad Request')
      rejected(await updateCall(id, 'call-1', A), 'Bad Request')
    })
  })

  describe('accepted without a check', () => {
    it.each([
      ['no Authorization', undefined],
      ['a non-JWT bearer', 'not-a-jwt'],
    ])('creates a session with %s', async (_name, bearer) => {
      const test = request(server).post(`${video}/v2/sessions`).send(sessionBody())
      const res = await (bearer === undefined ? test : test.set('Authorization', `Bearer ${bearer}`))
      expect(res.status).toBe(201)
    })

    it('creates a session whose client_id differs from the bearer', async () => {
      const res = await createSession(A, sessionBody(B))
      expect(res.status).toBe(201)
    })

    it.each([{ status: 'session_granted' }, { status: 'nope' }, {}])(
      'accepts a session update with %j',
      async (body) => {
        const res = await updateSession('1', A, body)
        expect(res.status).toBe(200)
        expect(res.text).toBe('')
      }
    )

    it.each([{}, { status: 'call_ended' }])('accepts a call update with %j for a call never created', async (body) => {
      const res = await updateCall('1', 'never-created', A, body)
      expect(res.status).toBe(200)
      expect(res.text).toBe('')
    })

    it('deletes the same session twice', async () => {
      expect((await deleteSession('1', A)).status).toBe(204)
      expect((await deleteSession('1', A)).status).toBe(204)
    })
  })

  describe('scenario-injected answers', () => {
    const routes = [
      ['video_session_create', 201, (clientId: string) => createSession(clientId)],
      ['video_session_update', 200, (clientId: string) => updateSession('1', clientId)],
      ['video_session_delete', 204, (clientId: string) => deleteSession('1', clientId)],
      ['video_call_create', 201, (clientId: string) => createCall('1', clientId)],
      ['video_call_update', 200, (clientId: string) => updateCall('1', 'call-1', clientId)],
      ['video_destinations', 200, (clientId: string) => getDestinations(clientId)],
      ['video_service_hours', 200, (clientId: string) => getHours(clientId)],
    ] as const

    it.each(routes)('answers %s with a one-shot 503, then its own answer', async (route, success, call) => {
      await setScenario({ route, client_id: A, fault: { status: 503 }, lifetime: 'once' })
      expect((await call(A)).status).toBe(503)
      expect((await call(A)).status).toBe(success)
    })

    it('the develop.md closed-at-create recipe answers as written', async () => {
      const retryAfter = 'Wed, 21 Oct 2026 07:28:00 GMT'
      await setScenario({
        route: 'video_session_create',
        client_id: A,
        fault: { status: 503, headers: { 'Retry-After': retryAfter }, body: { message: 'Service Unavailable' } },
        lifetime: 'once',
      })
      const res = await createSession(A)
      expect(res.status).toBe(503)
      expect(res.headers['retry-after']).toBe(retryAfter)
      expect(res.body).toEqual({ message: 'Service Unavailable' })
      expect((await createSession(A)).status).toBe(201)
    })

    it('the develop.md busy recipe answers as written', async () => {
      const body = { message: 'Max active video sessions has been exceeded.' }
      await setScenario({ route: 'video_session_create', client_id: A, fault: { status: 553, body }, lifetime: 'once' })
      const res = await createSession(A)
      expect(res.status).toBe(553)
      expect(res.body).toEqual(body)
    })

    it('a one-shot raw 401 on session create answers as injected, then the handler answers', async () => {
      await setScenario({
        route: 'video_session_create',
        client_id: A,
        fault: { status: 401, body: { message: 'Unauthorized' } },
        lifetime: 'once',
      })
      const res = await createSession(A)
      expect(res.status).toBe(401)
      expect(res.body).toEqual({ message: 'Unauthorized' })
      expect((await createSession(A)).status).toBe(201)
    })

    it('a raw 403 on session update answers as injected', async () => {
      await setScenario({
        route: 'video_session_update',
        client_id: A,
        fault: { status: 403, body: { message: 'Forbidden' } },
        lifetime: 'once',
      })
      const res = await updateSession('1', A)
      expect(res.status).toBe(403)
      expect(res.body).toEqual({ message: 'Forbidden' })
    })

    it('the develop.md session-ended recipe answers as written', async () => {
      const body = { message: 'Video session is not in an active state. Current status: SESSION_ENDED' }
      await setScenario({ route: 'video_session_delete', client_id: A, fault: { status: 404, body }, lifetime: 'once' })
      const res = await deleteSession('1', A)
      expect(res.status).toBe(404)
      expect(res.body).toEqual(body)
      // The app reads a 404 as an ended session when the message names it (isVideoSessionEndedError).
      expect((res.body as { message: string }).message).toContain('SESSION_ENDED')
    })

    it('the develop.md closed-screen recipe answers as written, with or without a bearer', async () => {
      await setScenario({
        route: 'video_service_hours',
        global: true,
        fault: { status: 200, body: CLOSED_HOURS },
        lifetime: 'sticky',
      })
      for (const clientId of [undefined, A]) {
        const res = await getHours(clientId)
        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toMatch(/json/)
        expect(res.body).toEqual(CLOSED_HOURS)
        expect((res.body as Hours).regular_service_periods).toEqual([])
      }
    })

    it('the develop.md no-queue recipe answers client A only', async () => {
      await setScenario({
        route: 'video_destinations',
        client_id: A,
        fault: { status: 200, body: [] },
        lifetime: 'sticky',
      })
      expect((await getDestinations(A)).body).toEqual([])
      expect((await getDestinations()).body).toEqual(REAL_DESTINATIONS)
      expect((await getDestinations(B)).body).toEqual(REAL_DESTINATIONS)
    })
  })

  describe('scenario targeting and the request log', () => {
    it('keeps one client fault from reaching another client or another route', async () => {
      await setScenario({ route: 'video_session_create', client_id: A, fault: { status: 503 }, lifetime: 'sticky' })
      expect((await createSession(B)).status).toBe(201)
      expect((await getHours(A)).status).toBe(200)
    })

    it('faults a GET carrying the bearer, and leaves a GET without one unconsumed', async () => {
      await setScenario({ route: 'video_service_hours', client_id: A, fault: { status: 503 }, lifetime: 'once' })
      expect((await getHours()).status).toBe(200)
      expect((await getHours(A)).status).toBe(503)
      expect((await getHours(A)).status).toBe(200)
    })

    it("lists A's seven calls in order", async () => {
      await createSession(A)
      await updateSession('1', A)
      await createCall('1', A)
      await updateCall('1', 'call-1', A)
      await deleteSession('1', A)
      await getDestinations(A)
      await getHours(A)

      const entries = (await log(`client_id=${A}`)).reverse()
      expect(entries.map((entry) => [entry.route, entry.status])).toEqual([
        ['video_session_create', 201],
        ['video_session_update', 200],
        ['video_call_create', 201],
        ['video_call_update', 200],
        ['video_session_delete', 204],
        ['video_destinations', 200],
        ['video_service_hours', 200],
      ])
    })

    it('logs bearerless GETs as unattributed, not under any client', async () => {
      await getDestinations()
      await getHours()

      const unattributed = (await log('unattributed=true')).reverse()
      expect(unattributed.map((entry) => [entry.route, entry.status])).toEqual([
        ['video_destinations', 200],
        ['video_service_hours', 200],
      ])
      expect(await log(`client_id=${A}`)).toEqual([])
    })

    it("attributes a session create to the body's client_id when there is no bearer", async () => {
      await createSession(undefined, sessionBody(A))
      expect((await log(`client_id=${A}`)).map((entry) => entry.route)).toEqual(['video_session_create'])
    })
  })

  describe('reset', () => {
    it('never reissues a session id after a full reset', async () => {
      const before = (await createSession(A)).body as Session
      await request(server).post('/__fake/reset').expect(204)
      const after = (await createSession(A)).body as Session
      expect(after.session_id).toBeGreaterThan(before.session_id)
    })
  })
})
