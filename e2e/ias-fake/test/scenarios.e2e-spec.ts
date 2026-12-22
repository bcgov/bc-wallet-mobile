import { BadRequestException, Controller, Get, HttpCode, Logger, Module, Param, Post } from '@nestjs/common'
import { BaseExceptionFilter } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { UnsecuredJWT } from 'jose'
import { connect, type Socket } from 'node:net'
import request from 'supertest'

import { MAX_HOLD_MS, TransportFaultService } from '../src/app/scenarios/services/transport-fault.service.js'
import { IasRoute, RouteName } from '../src/common/route-name/route-name.decorator.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { IdentityStore, SEED_IDENTITIES } from '../src/common/store/identity.store.js'
import { createTestApp } from './support/app.js'

const probe = { calls: 0, entered: 0, release: () => {}, gate: Promise.resolve() }

@Controller('__probe')
class ProbeController {
  @Post('form')
  @HttpCode(200)
  @RouteName('probe_form')
  form() {
    probe.calls++
    return { handled: true }
  }

  @Get('bearer')
  @RouteName('probe_bearer')
  bearer() {
    probe.calls++
    return { handled: true }
  }

  @Get('usercode/:usercode')
  @RouteName('probe_usercode')
  usercode(@Param('usercode') usercode: string) {
    probe.calls++
    return { handled: true, usercode }
  }

  @Get('throws')
  @RouteName('probe_throws')
  throws() {
    probe.calls++
    throw new BadRequestException('nope')
  }

  @Get('gate')
  @RouteName('probe_gate')
  async gate() {
    probe.entered++
    await probe.gate
    return { handled: true }
  }
}

@Controller('__probe-class')
@RouteName('probe_class')
class ProbeClassController {
  @Get('one')
  one() {
    probe.calls++
    return { handled: true }
  }
}

@Module({ controllers: [ProbeController, ProbeClassController] })
class ProbeModule {}

type Fault = { status: number; body?: unknown; headers?: Record<string, string | number> }
type View = {
  id: string
  route: string
  target: { client_id?: string; usercode?: string; global?: true }
  remaining: number | null
}
type Entry = {
  time: string
  method: string
  route: string
  path: string
  status: number | null
  scenario: string | null
}
type ErrorBody = { error: string; error_description?: string }

const f503: Fault = { status: 503, body: { error: 'temporarily_unavailable' } }
const f429: Fault = { status: 429, body: { error: 'slow_down' } }
const tokenFor = (clientId: string) => new UnsecuredJWT({ client_id: clientId }).encode()

describe('scenarios (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

  const seed = () => {
    const clients = app.get(ClientStore)
    const deviceCodes = app.get(DeviceCodeStore)
    for (const clientId of ['a', 'b', 'global', 'unattributed']) {
      clients.save({
        clientId,
        registrationAccessToken: `rat-${clientId}`,
        metadata: {},
        jwks: { keys: [] },
        createdAt: new Date(),
      })
    }
    for (const clientId of ['a', 'b']) {
      deviceCodes.save({
        deviceCode: `dc-${clientId}`,
        userCode: `USER${clientId.toUpperCase()}`,
        clientId,
        status: DeviceCodeStatus.Pending,
        expiresAt: new Date(Date.now() + 3_600_000),
      })
    }
  }

  const put = (body: unknown) =>
    request(server)
      .put('/__fake/scenarios')
      .send(body as object)
  const list = async (query = '') =>
    (await request(server).get(`/__fake/scenarios${query}`)).body as { scenarios: View[] }
  const log = async (query: string) =>
    (await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }
  const callBearer = (clientId: string) =>
    request(server)
      .get('/__probe/bearer')
      .set('Authorization', `Bearer ${tokenFor(clientId)}`)
  const callForm = (clientId: string) =>
    request(server).post('/__probe/form').type('form').send({ client_id: clientId })
  const setScenario = async (body: object) => (await put(body).expect(200)).body as View

  beforeAll(async () => {
    app = await createTestApp({ imports: [ProbeModule] })
    server = app.getHttpServer()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    seed()
    probe.calls = 0
    probe.entered = 0
  })

  describe('set a scenario', () => {
    it('answers the next call with exactly the fault and skips the handler', async () => {
      const view = await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'once' })
      expect(view).toMatchObject({ route: 'probe_bearer', target: { client_id: 'a' }, remaining: 1 })

      const res = await callBearer('a')
      expect(res.status).toBe(503)
      expect(res.body).toEqual(f503.body)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(probe.calls).toBe(0)
    })

    it('sends a string body verbatim with the given Content-Type', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { status: 502, body: '<h1>Bad gateway</h1>', headers: { 'Content-Type': 'text/html' } },
        lifetime: 'once',
      })
      const res = await callBearer('a')
      expect(res.status).toBe(502)
      expect(res.text).toBe('<h1>Bad gateway</h1>')
      expect(res.headers['content-type']).toBe('text/html')
    })

    it('sends Retry-After as delay-seconds', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { status: 429, headers: { 'Retry-After': '30' } },
        lifetime: 'once',
      })
      const res = await callBearer('a')
      expect(res.status).toBe(429)
      expect(res.headers['retry-after']).toBe('30')
      expect(res.text).toBe('')
    })

    it('answers the fault, not a 304, when the request is conditional on its ETag', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { status: 200, body: { stale: false }, headers: { ETag: '"abc"' } },
        lifetime: 'once',
      })
      const res = await callBearer('a').set('If-None-Match', '"abc"')
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ stale: false })
      expect(res.headers.etag).toBe('"abc"')
    })

    it('lists the real route names, sorted, when the route is unknown', async () => {
      const res = await put({ route: 'tokne', client_id: 'a', fault: f503, lifetime: 'once' })
      const description = (res.body as ErrorBody).error_description ?? ''
      const names = /\(known: (.*)\)$/.exec(description)?.[1].split(', ') ?? []
      expect(names).toEqual(expect.arrayContaining(['discovery', 'token', 'probe_bearer']))
      expect(names).toEqual([...names].sort())
    })

    it('rejects a query string on PUT and leaves the existing scenario and the globals alone', async () => {
      const first = await setScenario({ route: 'probe_bearer', client_id: 'a', sequence: [f503, f429] })
      expect((await callBearer('a')).status).toBe(503)

      const res = await request(server)
        .put('/__fake/scenarios?client_id=a')
        .send({ route: 'probe_bearer', global: true, fault: f503, lifetime: 'sticky' })
      expect(res.status).toBe(400)
      expect((await list('?client_id=a')).scenarios).toMatchObject([{ id: first.id, remaining: 1 }])
      expect((await list('?global=true')).scenarios).toEqual([])
    })

    it('rejects a mistyped route and accepts an IAS route that is not built yet', async () => {
      const bad = await put({ route: 'tokne', client_id: 'a', fault: f503, lifetime: 'once' })
      expect(bad.status).toBe(400)
      expect((bad.body as ErrorBody).error).toBe('invalid_request')
      await put({ route: IasRoute.Services, client_id: 'a', fault: f503, lifetime: 'once' }).expect(200)
    })

    it('echoes the fault as set, without empty headers', async () => {
      const view = (await put({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'once' })).body as {
        fault: Fault
      }
      expect(view.fault).toEqual(f503)
    })

    it('keeps the old scenario, its id and its cursor when a replacement is invalid', async () => {
      const first = await setScenario({ route: 'probe_bearer', client_id: 'a', sequence: [f503, f429] })
      expect((await callBearer('a')).status).toBe(503)

      await put({ route: 'probe_bearer', client_id: 'a', sequence: [{ status: 99 }] }).expect(400)
      const [kept] = (await list('?client_id=a')).scenarios
      expect(kept).toMatchObject({ id: first.id, remaining: 1 })
      expect((await callBearer('a')).status).toBe(429)
    })
  })

  describe('targeting', () => {
    it('fires for the targeted client and not for another on the same route', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'sticky' })
      expect((await callBearer('b')).status).toBe(200)
      expect((await callBearer('a')).status).toBe(503)
      expect((await callBearer('b')).status).toBe(200)
    })

    it('attributes a form client_id', async () => {
      await setScenario({ route: 'probe_form', client_id: 'a', fault: f503, lifetime: 'sticky' })
      expect((await callForm('b')).status).toBe(200)
      expect((await callForm('a')).status).toBe(503)
    })

    it('targets a usercode through its client and keeps the scenario after the code is consumed', async () => {
      const view = await setScenario({ route: 'probe_bearer', usercode: 'USER-A', fault: f503, lifetime: 'sticky' })
      expect(view.target).toEqual({ client_id: 'a', usercode: 'USER-A' })
      expect((await callBearer('a')).status).toBe(503)
      expect((await callBearer('b')).status).toBe(200)

      app.get(DeviceCodeStore).delete('dc-a')
      expect((await callBearer('a')).status).toBe(503)
      expect((await list('?client_id=a')).scenarios).toHaveLength(1)
      const gone = await request(server).get('/__fake/scenarios?usercode=USER-A')
      expect(gone.status).toBe(404)
      expect(gone.body).toEqual({ error: 'unknown_usercode' })
    })

    it('answers 404 for an unknown usercode and 400 for no target or two', async () => {
      const unknown = await put({ route: 'probe_bearer', usercode: 'NOPE', fault: f503, lifetime: 'once' })
      expect(unknown.status).toBe(404)
      await put({ route: 'probe_bearer', fault: f503, lifetime: 'once' }).expect(400)
      await put({ route: 'probe_bearer', client_id: 'a', global: true, fault: f503, lifetime: 'once' }).expect(400)
      await put({ route: 'probe_bearer', global: false, fault: f503, lifetime: 'once' }).expect(400)
      expect((await list()).scenarios).toEqual([])
    })

    it('lets the path usercode win over the caller own bearer', async () => {
      await setScenario({ route: 'probe_usercode', client_id: 'a', fault: f503, lifetime: 'once' })
      const res = await request(server)
        .get('/__probe/usercode/USER-A')
        .set('Authorization', `Bearer ${tokenFor('b')}`)
      expect(res.status).toBe(503)
      expect((await log('?client_id=a')).requests).toHaveLength(1)
      expect((await log('?client_id=b')).requests).toEqual([])
    })

    it('leaves an unknown path usercode unattributed, whatever the bearer says', async () => {
      await setScenario({ route: 'probe_usercode', client_id: 'b', fault: f503, lifetime: 'sticky' })
      const res = await request(server)
        .get('/__probe/usercode/NOPE')
        .set('Authorization', `Bearer ${tokenFor('b')}`)
      expect(res.status).toBe(200)
      expect((await log('?unattributed=true')).requests).toHaveLength(1)
      expect((await log('?client_id=b')).requests).toEqual([])
    })

    it('lets a client scenario shadow a global one, even on a pass step', async () => {
      const global = await setScenario({ route: 'probe_bearer', global: true, fault: f429, lifetime: { calls: 2 } })
      const own = await setScenario({ route: 'probe_bearer', client_id: 'a', sequence: ['pass', f503] })

      const first = await callBearer('a')
      expect(first.status).toBe(200)
      expect((await log('?client_id=a')).requests[0]).toMatchObject({ status: 200, scenario: null })

      const second = await callBearer('a')
      expect(second.status).toBe(503)
      expect((await log('?client_id=a')).requests[0]).toMatchObject({ status: 503, scenario: own.id })
      expect((await list('?global=true')).scenarios).toMatchObject([{ id: global.id, remaining: 2 }])

      const other = await callBearer('b')
      expect(other.status).toBe(429)
      expect((await log('?client_id=b')).requests[0]).toMatchObject({ status: 429, scenario: global.id })
      expect((await list('?global=true')).scenarios).toMatchObject([{ id: global.id, remaining: 1 }])
    })

    it('hooks a global scenario into a real IAS route by name, with no controller change', async () => {
      await setScenario({ route: IasRoute.Discovery, global: true, fault: f503, lifetime: 'once' })
      const first = await request(server).get('/device/.well-known/openid-configuration')
      expect(first.status).toBe(503)
      expect(first.body).toEqual(f503.body)
      const second = await request(server).get('/device/.well-known/openid-configuration')
      expect(second.status).toBe(200)
    })

    it('hooks a scenario into a controller tagged at class level', async () => {
      await setScenario({ route: 'probe_class', global: true, fault: f503, lifetime: 'once' })
      expect((await request(server).get('/__probe-class/one')).status).toBe(503)
      expect((await request(server).get('/__probe-class/one')).status).toBe(200)
    })
  })

  describe('lifetime', () => {
    const statuses = async (calls: number) => {
      const out: number[] = []
      for (let i = 0; i < calls; i++) out.push((await callBearer('a')).status)
      return out
    }

    it('once: 503 then 200', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'once' })
      expect(await statuses(3)).toEqual([503, 200, 200])
      expect((await list()).scenarios).toEqual([])
    })

    it('next N calls', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: { calls: 2 } })
      expect(await statuses(4)).toEqual([503, 503, 200, 200])
    })

    it('sticky: every call faults and the scenario stays listed', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'sticky' })
      expect(await statuses(3)).toEqual([503, 503, 503])
      expect((await list()).scenarios).toMatchObject([{ remaining: null }])
    })

    it('sequence: fail, fail, then succeed', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', sequence: [f503, f503] })
      expect(await statuses(3)).toEqual([503, 503, 200])
      expect((await list()).scenarios).toEqual([])
    })
  })

  describe('list and clear', () => {
    beforeEach(async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: { calls: 3 } })
      await setScenario({ route: 'probe_bearer', client_id: 'b', fault: f503, lifetime: 'sticky' })
      await setScenario({ route: 'probe_form', global: true, fault: f503, lifetime: 'once' })
    })

    it('lists everything with no query, with remaining', async () => {
      const { scenarios } = await list()
      expect(scenarios).toHaveLength(3)
      expect(scenarios.map((s) => s.remaining).sort()).toEqual([1, 3, null].sort())
    })

    it('lists one target', async () => {
      expect((await list('?client_id=a')).scenarios).toMatchObject([{ target: { client_id: 'a' } }])
      expect((await list('?global=true')).scenarios).toMatchObject([{ target: { global: true } }])
      expect((await list('?usercode=USER-B')).scenarios).toMatchObject([{ target: { client_id: 'b' } }])
    })

    it('clears one client only', async () => {
      await request(server).delete('/__fake/scenarios?client_id=a').expect(204)
      expect((await list()).scenarios).toHaveLength(2)
      expect((await list('?client_id=a')).scenarios).toEqual([])
    })

    it('clears the global scenarios only', async () => {
      await request(server).delete('/__fake/scenarios?global=true').expect(204)
      expect((await list('?global=true')).scenarios).toEqual([])
      expect((await list()).scenarios).toHaveLength(2)
    })

    it.each(['', '?client_id=', '?client_id=a&client_id=b', '?bogus=1', '?client_id=a&global=true', '?global=false'])(
      'answers 400 for DELETE %s and removes nothing',
      async (query) => {
        await request(server).delete(`/__fake/scenarios${query}`).expect(400)
        expect((await list()).scenarios).toHaveLength(3)
      }
    )
  })

  describe('reset', () => {
    const seedState = async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'sticky' })
      await setScenario({ route: 'probe_bearer', client_id: 'b', fault: f503, lifetime: 'sticky' })
      await setScenario({ route: 'probe_form', global: true, fault: f503, lifetime: 'sticky' })
      await callBearer('a')
      await callBearer('b')
      await request(server).get('/device/.well-known/openid-configuration')
    }

    it('resets one client by id and leaves the others and the global scenarios', async () => {
      await seedState()
      await request(server).post('/__fake/reset?client_id=a').expect(204)

      expect(app.get(ClientStore).get('a')).toBeUndefined()
      expect(app.get(ClientStore).get('b')).toBeDefined()
      expect((await list('?client_id=a')).scenarios).toEqual([])
      expect((await list('?client_id=b')).scenarios).toHaveLength(1)
      expect((await list('?global=true')).scenarios).toHaveLength(1)
      expect((await log('?client_id=a')).requests).toEqual([])
      expect((await log('?client_id=b')).requests).toHaveLength(1)
      expect((await log('?unattributed=true')).requests).toHaveLength(1)
    })

    it('resets one client by usercode, through the device code', async () => {
      await seedState()
      await request(server).post('/__fake/reset?usercode=USER-A').expect(204)

      expect(app.get(ClientStore).get('a')).toBeUndefined()
      expect(app.get(DeviceCodeStore).getByUserCode('USERA')).toBeUndefined()
      expect((await list('?client_id=a')).scenarios).toEqual([])
      expect((await log('?client_id=a')).requests).toEqual([])
      expect((await list('?client_id=b')).scenarios).toHaveLength(1)
      expect((await log('?client_id=b')).requests).toHaveLength(1)
    })

    it('answers 404 for an unknown usercode and changes nothing', async () => {
      await seedState()
      await request(server).post('/__fake/reset?usercode=NOPE').expect(404)
      expect((await list()).scenarios).toHaveLength(3)
    })

    it('resets everything with no target, restoring the seed personas', async () => {
      await seedState()
      app.get(IdentityStore).save({ ...SEED_IDENTITIES[0], id: 'extra', csn: 'S99' })
      await request(server).post('/__fake/reset').expect(204)

      expect(app.get(ClientStore).list()).toEqual([])
      expect(app.get(IdentityStore).list()).toEqual(SEED_IDENTITIES)
      expect((await list()).scenarios).toEqual([])
      expect((await log('?client_id=a')).requests).toEqual([])
      expect((await log('?client_id=b')).requests).toEqual([])
      expect((await log('?unattributed=true')).requests).toEqual([])
    })

    it.each([
      ['an empty client_id', '?client_id=', undefined],
      ['two client_ids', '?client_id=a&client_id=b', undefined],
      ['two selectors', '?client_id=a&usercode=USER-B', undefined],
      ['global', '?global=true', undefined],
      ['an unknown key', '?bogus=1', undefined],
      ['a JSON body', '', { client_id: 'a' }],
      ['an empty JSON body', '', {}],
      ['a body with a query', '?client_id=a', { client_id: 'a' }],
      ['an unparsed text/plain body', '', 'client_id=a'],
    ])('rejects %s and leaves both clients intact', async (_name, query, body) => {
      await seedState()
      const before = {
        scenarios: await list(),
        a: await log('?client_id=a'),
        b: await log('?client_id=b'),
        anonymous: await log('?unattributed=true'),
      }

      const req = request(server).post(`/__fake/reset${query}`)
      if (typeof body === 'string') req.type('text/plain')
      await (body === undefined ? req : req.send(body)).expect(400)

      expect(app.get(ClientStore).get('a')).toBeDefined()
      expect(app.get(ClientStore).get('b')).toBeDefined()
      expect(app.get(DeviceCodeStore).get('dc-a')).toBeDefined()
      expect({
        scenarios: await list(),
        a: await log('?client_id=a'),
        b: await log('?client_id=b'),
        anonymous: await log('?unattributed=true'),
      }).toEqual(before)
    })

    it('drops a call that spans the reset and does not bring its entry back', async () => {
      let release = () => {}
      probe.gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const held = request(server)
        .get('/__probe/gate')
        .set('Authorization', `Bearer ${tokenFor('a')}`)
        .then((res) => res)
      try {
        const deadline = Date.now() + 2000
        while (probe.entered === 0) {
          if (Date.now() > deadline) throw new Error('the gated handler was never entered')
          await new Promise((resolve) => setTimeout(resolve, 5))
        }

        expect((await log('?client_id=a')).requests).toMatchObject([{ route: 'probe_gate', status: null }])
        await request(server).post('/__fake/reset?client_id=a').expect(204)
        release()
        expect((await held).status).toBe(200)
        expect((await log('?client_id=a')).requests).toEqual([])
      } finally {
        release()
        await held.catch(() => undefined)
      }
    })
  })

  describe('request log', () => {
    it('records pass, fault and thrown calls newest first, without bodies', async () => {
      const before = Date.now()
      const scenario = await setScenario({ route: 'probe_form', client_id: 'a', sequence: ['pass', f503] })
      await callForm('a')
      await callForm('a')
      await request(server)
        .get('/__probe/throws?secret=1')
        .set('Authorization', `Bearer ${tokenFor('a')}`)

      const { requests } = await log('?client_id=a')
      expect(requests).toHaveLength(3)
      expect(requests.map((entry) => entry.route)).toEqual(['probe_throws', 'probe_form', 'probe_form'])
      for (const entry of requests) {
        expect(Object.keys(entry).sort()).toEqual(['method', 'path', 'route', 'scenario', 'status', 'time'])
        expect(Date.parse(entry.time)).toBeGreaterThanOrEqual(before - 1000)
        expect(Date.parse(entry.time)).toBeLessThanOrEqual(Date.now() + 1000)
      }
      expect(requests[0]).toMatchObject({ method: 'GET', path: '/__probe/throws', status: 400, scenario: null })
      expect(requests[1]).toMatchObject({ method: 'POST', path: '/__probe/form', status: 503, scenario: scenario.id })
      expect(requests[2]).toMatchObject({ status: 200, scenario: null })
    })

    it('puts calls with no client in the unattributed bucket only', async () => {
      await request(server).get('/device/.well-known/openid-configuration').expect(200)
      expect((await log('?unattributed=true')).requests).toMatchObject([{ route: 'discovery', status: 200 }])
      expect((await log('?client_id=a')).requests).toEqual([])
    })

    it('does not log control calls or an unmatched route', async () => {
      await request(server).get('/__fake/health').expect(200)
      await list()
      await request(server).post('/device/nonces').send({ client_id: 'a' }).expect(404)
      expect((await log('?unattributed=true')).requests).toEqual([])
      expect((await log('?client_id=a')).requests).toEqual([])
    })

    it('answers 400 without exactly one selector', async () => {
      await request(server).get('/__fake/requests').expect(400)
      await request(server).get('/__fake/requests?client_id=a&unattributed=true').expect(400)
      await request(server).get('/__fake/requests?global=true').expect(400)
    })

    it('reads by usercode', async () => {
      await callBearer('a')
      expect((await log('?usercode=USER-A')).requests).toHaveLength(1)
      await request(server).get('/__fake/requests?usercode=NOPE').expect(404)
    })
  })

  describe('isolation', () => {
    it("never lets one client's scenarios, delete or reset change another's", async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: f503, lifetime: 'sticky' })
      await setScenario({ route: 'probe_bearer', client_id: 'b', fault: f429, lifetime: 'sticky' })
      await callBearer('a')
      await callBearer('b')

      await request(server).delete('/__fake/scenarios?client_id=a').expect(204)
      await request(server).post('/__fake/reset?client_id=a').expect(204)

      expect((await callBearer('b')).status).toBe(429)
      expect((await list('?client_id=b')).scenarios).toHaveLength(1)
      expect((await log('?client_id=b')).requests).toHaveLength(2)
    })

    it('keeps a client called "global" or "unattributed" apart from those targets', async () => {
      await setScenario({ route: 'probe_bearer', global: true, fault: f429, lifetime: 'sticky' })
      await request(server).get('/device/.well-known/openid-configuration').expect(200)
      await callBearer('global')
      await callBearer('unattributed')

      expect((await list('?client_id=global')).scenarios).toEqual([])
      await request(server).delete('/__fake/scenarios?client_id=global').expect(204)
      expect((await list('?global=true')).scenarios).toHaveLength(1)

      expect((await log('?client_id=unattributed')).requests).toHaveLength(1)
      expect((await log('?unattributed=true')).requests).toHaveLength(1)
      await request(server).post('/__fake/reset?client_id=unattributed').expect(204)
      expect((await log('?unattributed=true')).requests).toHaveLength(1)
      expect((await list('?global=true')).scenarios).toHaveLength(1)
    })
  })

  describe('fault catalogue', () => {
    const SHAGGY = { card_serial_number: 'C42606379', birth_date: '1998-11-14' }
    type ViewWithFault = View & { fault: { name?: string; status: number; headers?: Record<string, string> } }

    const lookup = (clientId: string) =>
      request(server)
        .post('/device/devicecode')
        .type('form')
        .send({ response_type: 'device_code', client_id: clientId, scope: 'openid', ...SHAGGY })
    const tokenCall = (clientId: string) =>
      request(server).post('/device/token').type('form').send({ client_id: clientId })

    it('locks a card lookup out for one client, end to end, and leaves its device codes alone', async () => {
      const scenario = (await setScenario({
        route: 'device_authorization',
        client_id: 'a',
        fault: 'birthdate_lockout',
        lifetime: 'once',
      })) as ViewWithFault
      expect(scenario.fault).toMatchObject({
        name: 'birthdate_lockout',
        status: 503,
        headers: { 'Retry-After': '600', 'Content-Type': 'text/html' },
      })
      const seeded = structuredClone(app.get(DeviceCodeStore).listByClient('a'))

      const other = await lookup('b')
      expect(other.status).toBe(200)
      expect((await list('?client_id=a')).scenarios).toMatchObject([
        { id: scenario.id, remaining: 1, fault: { name: 'birthdate_lockout' } },
      ])

      const locked = await lookup('a')
      expect(locked.status).toBe(503)
      expect(locked.headers['retry-after']).toBe('600')
      expect(locked.headers['content-type']).toMatch(/^text\/html/)
      expect(Math.abs(Date.now() - new Date(locked.headers.date).getTime())).toBeLessThan(5000)
      expect(locked.text).toContain('503 - Service Unavailable')
      expect(app.get(DeviceCodeStore).listByClient('a')).toEqual(seeded)

      const next = await lookup('a')
      const body = next.body as { device_code: string; user_code: string }
      expect(next.status).toBe(200)
      expect(body.device_code).toEqual(expect.any(String))
      expect(body.user_code).toEqual(expect.any(String))
      expect((await list('?client_id=a')).scenarios).toEqual([])

      const { requests } = await log('?client_id=a')
      expect(requests).toMatchObject([
        { route: 'device_authorization', status: 200, scenario: null },
        { route: 'device_authorization', status: 503, scenario: scenario.id },
      ])
    })

    it('sends a card error as an invalid_request whose description is the code', async () => {
      await setScenario({ route: 'device_authorization', client_id: 'a', fault: 'card_expired', lifetime: 'once' })
      const res = await lookup('a')
      expect(res.status).toBe(400)
      expect(res.headers['content-type']).toMatch(/application\/json/)
      expect(res.body).toEqual({ error: 'invalid_request', error_description: 'card_expired' })
    })

    it('sends invalid_registration_request with the code as the error', async () => {
      await setScenario({
        route: 'device_authorization',
        client_id: 'a',
        fault: 'invalid_registration_request',
        lifetime: 'once',
      })
      const res = await lookup('a')
      const body = res.body as ErrorBody
      expect(res.status).toBe(400)
      expect(body.error).toBe('invalid_registration_request')
      expect(body.error_description).toContain('client is in invalid')
    })

    it('answers a token fault with the same cache headers as the real token route', async () => {
      const real = await tokenCall('a')
      expect(real.status).toBeGreaterThanOrEqual(400)
      expect(real.headers['cache-control']).toBeDefined()
      expect(real.headers.pragma).toBeDefined()

      await setScenario({ route: 'token', client_id: 'a', fault: 'client_not_found', lifetime: 'once' })
      const res = await tokenCall('a')
      const body = res.body as ErrorBody
      expect(res.status).toBe(401)
      expect(body.error_description).toMatch(/^Could not find client/)
      expect(res.headers['cache-control']).toBe(real.headers['cache-control'])
      expect(res.headers.pragma).toBe(real.headers.pragma)
    })

    it('gives an any-route fault on token the real token route cache headers', async () => {
      const real = await tokenCall('a')
      await setScenario({ route: 'token', client_id: 'a', fault: 'rate_limited', lifetime: 'once' })
      const res = await tokenCall('a')
      expect(res.status).toBe(429)
      expect(res.headers['retry-after']).toBe('60')
      expect(res.headers['content-type']).toMatch(/^text\/html/)
      expect(res.headers['cache-control']).toBe(real.headers['cache-control'])
      expect(res.headers.pragma).toBe(real.headers.pragma)
    })

    it('answers the unsupported OS error on registration and on registration update', async () => {
      await setScenario({ route: 'register', global: true, fault: 'unsupported_os_version', lifetime: 'once' })
      await setScenario({ route: 'register_update', global: true, fault: 'unsupported_os_version', lifetime: 'once' })
      const post = await request(server).post('/device/register').send({})
      const put = await request(server).put('/device/register/a').send({})
      for (const res of [post, put]) {
        const body = res.body as ErrorBody
        expect(res.status).toBe(400)
        expect(body.error).toBe('invalid_client_metadata')
        expect(body.error_description?.toLowerCase()).toContain('unsupported os version')
      }
    })

    it('answers an any-route fault on userinfo', async () => {
      await setScenario({ route: 'userinfo', global: true, fault: 'too_many_attempts', lifetime: 'once' })
      const res = await request(server).get('/device/userinfo')
      expect(res.status).toBe(400)
      expect((res.body as ErrorBody).error).toBe('too_many_attempts')

      await setScenario({ route: 'userinfo', global: true, fault: 'rate_limited', lifetime: 'once' })
      const limited = await request(server).get('/device/userinfo')
      expect(limited.status).toBe(429)
      expect(limited.headers['retry-after']).toBe('60')
      expect(limited.text).toContain('429 - Too Many Requests')
    })

    it('rejects a name on the wrong route, and an unknown name, and changes nothing', async () => {
      const first = await setScenario({
        route: 'token',
        client_id: 'a',
        fault: 'authorization_pending',
        lifetime: 'sticky',
      })
      const before = await list()
      for (const fault of ['card_expired', 'no_such_fault', 'pass']) {
        const res = await put({ route: 'token', client_id: 'a', fault, lifetime: 'once' })
        expect(res.status).toBe(400)
        expect((res.body as ErrorBody).error).toBe('invalid_request')
      }
      expect(await list()).toEqual(before)
      expect((await list('?client_id=a')).scenarios).toMatchObject([{ id: first.id }])
    })

    it('lists, in the unknown-name error, the any-route names and not the ones bound to other routes', async () => {
      const res = await put({ route: 'token', client_id: 'a', fault: 'no_such_fault', lifetime: 'once' })
      const names = /\(known for token: (.*)\)$/.exec((res.body as ErrorBody).error_description ?? '')?.[1].split(', ')
      expect(names).toEqual([...(names ?? [])].sort())
      expect(names).toEqual(expect.arrayContaining(['authorization_pending', 'too_many_attempts', 'rate_limited']))
      expect(names).not.toContain('card_expired')
      expect(names).not.toContain('unsupported_os_version')
    })

    it('takes a name as a sequence step', async () => {
      await setScenario({
        route: 'device_authorization',
        client_id: 'a',
        sequence: ['birthdate_lockout', 'pass'],
      })
      expect((await lookup('a')).status).toBe(503)
      expect((await lookup('a')).status).toBe(200)
    })
  })

  describe('transport faults', () => {
    type Server = ReturnType<NestExpressApplication['getHttpServer']>
    const drop = { kind: 'drop' }
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

    // A supertest request is lazy: `.then` is what sends it, so call this before polling for the call.
    const settle = (call: PromiseLike<{ status: number }>): Promise<number | string> =>
      Promise.resolve(
        call.then(
          (res) => res.status,
          (error: { code?: string }) => error.code ?? 'error'
        )
      )

    const arrived = async (target: Server, query: string, scenarioId: string) => {
      const deadline = Date.now() + 2000
      for (;;) {
        const { requests } = (await request(target).get(`/__fake/requests${query}`)).body as { requests: Entry[] }
        if (requests.some((entry) => entry.scenario === scenarioId)) return
        if (Date.now() > deadline) throw new Error(`no call arrived for scenario ${scenarioId}`)
        await wait(5)
      }
    }

    const rawText = (res: request.Response, done: (error: Error | null, body: string) => void) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => (text += chunk))
      res.on('end', () => done(null, text))
    }

    it.each([500, 502, 503, 504])('answers %i with an empty body and skips the handler', async (status) => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: { status }, lifetime: 'once' })
      const res = await callBearer('a')
      expect(res.status).toBe(status)
      expect(res.text).toBe('')
      expect(probe.calls).toBe(0)
    })

    it('injects a cap above the 90 second client timeout', () => {
      expect(app.get(TransportFaultService).maxHoldMs).toBeGreaterThan(90_000)
    })

    it('latency waits, then runs the real handler', async () => {
      const view = await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { kind: 'latency', ms: 100 },
        lifetime: 'once',
      })
      const started = Date.now()
      const res = await callBearer('a')

      expect(Date.now() - started).toBeGreaterThanOrEqual(90)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ handled: true })
      expect(probe.calls).toBe(1)
      expect((await log('?client_id=a')).requests).toMatchObject([{ status: 200, scenario: view.id }])
    })

    it('latency holds the handler back, and a client that leaves cancels it', async () => {
      const view = await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { kind: 'latency', ms: 60_000 },
        lifetime: 'once',
      })
      const defaultHandler = vi.spyOn(BaseExceptionFilter.prototype, 'catch')
      const logged = vi.spyOn(Logger.prototype, 'log')
      try {
        // Positive control: a thrown exception does reach Nest's default handler.
        await request(server)
          .get('/__probe/throws')
          .set('Authorization', `Bearer ${tokenFor('b')}`)
          .expect(400)
        expect(defaultHandler).toHaveBeenCalled()
        defaultHandler.mockClear()
        probe.calls = 0

        const left = settle(callBearer('a').timeout(50))
        await arrived(server, '?client_id=a', view.id)
        expect(probe.calls).toBe(0)
        expect((await log('?client_id=a')).requests).toMatchObject([{ status: null, scenario: view.id }])

        expect(await left).toBe('ECONNABORTED')
        const deadline = Date.now() + 2000
        while (!logged.mock.calls.some(([message]) => String(message).startsWith('latency abandoned'))) {
          if (Date.now() > deadline) throw new Error('the delayed call was never cancelled')
          await wait(5)
        }
        const next = await callBearer('a')
        expect(next.status).toBe(200)
        expect(probe.calls).toBe(1)
        expect((await log('?client_id=a')).requests).toMatchObject([
          { status: 200, scenario: null },
          { status: null, scenario: view.id },
        ])
        expect(defaultHandler).not.toHaveBeenCalled()
      } finally {
        defaultHandler.mockRestore()
        logged.mockRestore()
      }
    })

    it('hang outlasts the client timeout and skips the handler', async () => {
      const view = await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { kind: 'hang' },
        lifetime: 'once',
      })
      const hung = settle(callBearer('a').timeout(50))
      await arrived(server, '?client_id=a', view.id)

      expect(await hung).toBe('ECONNABORTED')
      expect(probe.calls).toBe(0)
      expect((await log('?client_id=a')).requests).toMatchObject([{ status: null, scenario: view.id }])
      expect((await list('?client_id=a')).scenarios).toEqual([])
      expect((await callBearer('a')).status).toBe(200)
    })

    it('drop destroys the socket and skips the handler', async () => {
      const view = await setScenario({ route: 'probe_bearer', client_id: 'a', fault: drop, lifetime: 'once' })
      expect(await settle(callBearer('a'))).toBe('ECONNRESET')
      expect(probe.calls).toBe(0)
      expect((await log('?client_id=a')).requests).toMatchObject([{ status: null, scenario: view.id }])
    })

    it('answers 200 with an empty body and no content type', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: { status: 200 }, lifetime: 'once' })
      const res = await callBearer('a')
      expect(res.status).toBe(200)
      expect(res.text).toBe('')
      expect(res.headers['content-length']).toBe('0')
      expect(res.headers['content-type']).toBeUndefined()
      expect(probe.calls).toBe(0)
    })

    it('sends malformed JSON verbatim as application/json', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { status: 200, headers: { 'Content-Type': 'application/json' }, body: '{"keys":' },
        lifetime: 'once',
      })
      // superagent's own JSON parser would reject this body.
      const res = await callBearer('a').buffer(true).parse(rawText)
      const text = res.body as string
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('application/json')
      expect(text).toBe('{"keys":')
      expect(() => JSON.parse(text) as unknown).toThrow()
    })

    it('sends a wrong content type with the text verbatim', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { status: 200, headers: { 'Content-Type': 'text/html' }, body: '{"handled":true}' },
        lifetime: 'once',
      })
      const res = await callBearer('a')
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('text/html')
      expect(res.text).toBe('{"handled":true}')
    })

    it('no_date sends the real status response without a Date header, once', async () => {
      await setScenario({ route: 'cardtap_status', global: true, fault: { kind: 'no_date' }, lifetime: 'once' })
      const first = await request(server).get('/cardtap/v3/status/ios/mobile_card')
      expect(first.status).toBe(200)
      expect((first.body as { status: string }).status).toBe('ok')
      expect(first.headers.date).toBeUndefined()

      const second = await request(server).get('/cardtap/v3/status/ios/mobile_card')
      expect(Number.isNaN(Date.parse(second.headers.date))).toBe(false)
    })

    it('combines kinds, a response fault, pass and a short latency in one sequence', async () => {
      await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        sequence: [drop, f503, 'pass', { kind: 'latency', ms: 20 }],
      })
      const remaining = async () => (await list('?client_id=a')).scenarios[0]?.remaining

      expect(await remaining()).toBe(4)
      expect(await settle(callBearer('a'))).toBe('ECONNRESET')
      expect(await remaining()).toBe(3)
      expect(await settle(callBearer('a'))).toBe(503)
      expect(await remaining()).toBe(2)
      expect(await settle(callBearer('a'))).toBe(200)
      expect(await remaining()).toBe(1)
      expect(await settle(callBearer('a'))).toBe(200)
      expect(await remaining()).toBeUndefined()
      expect(probe.calls).toBe(2)
    })

    it('fires for the targeted client and not for another on the same route', async () => {
      await setScenario({ route: 'probe_bearer', client_id: 'a', fault: drop, lifetime: 'sticky' })
      expect((await callBearer('b')).status).toBe(200)
      expect(await settle(callBearer('a'))).toBe('ECONNRESET')
    })

    it('a reset of one client ends its delayed call and leaves the others', async () => {
      const a = await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { kind: 'latency', ms: 60_000 },
        lifetime: 'once',
      })
      const b = await setScenario({
        route: 'probe_bearer',
        client_id: 'b',
        fault: { kind: 'latency', ms: 300 },
        lifetime: 'once',
      })
      const heldA = settle(callBearer('a'))
      const heldB = settle(callBearer('b'))
      await arrived(server, '?client_id=a', a.id)
      await arrived(server, '?client_id=b', b.id)

      await request(server).post('/__fake/reset?client_id=a').expect(204)

      expect(await heldA).toBe('ECONNRESET')
      expect(await heldB).toBe(200)
      expect(probe.calls).toBe(1)
    })

    it('a reset of one client ends its hung call and leaves the others', async () => {
      const a = await setScenario({ route: 'probe_bearer', client_id: 'a', fault: { kind: 'hang' }, lifetime: 'once' })
      const b = await setScenario({
        route: 'probe_bearer',
        client_id: 'b',
        fault: { kind: 'latency', ms: 300 },
        lifetime: 'once',
      })
      const heldA = settle(callBearer('a'))
      const heldB = settle(callBearer('b'))
      await arrived(server, '?client_id=a', a.id)
      await arrived(server, '?client_id=b', b.id)

      await request(server).post('/__fake/reset?client_id=a').expect(204)

      expect(await heldA).toBe('ECONNRESET')
      expect(await heldB).toBe(200)
    })

    it.each([{ kind: 'latency', ms: 60_000 }, { kind: 'hang' }])(
      'deleting a registration ends its $kind call and leaves the others held',
      async (heldFault) => {
        const a = await setScenario({ route: 'probe_bearer', client_id: 'a', fault: heldFault, lifetime: 'once' })
        const b = await setScenario({
          route: 'probe_bearer',
          client_id: 'b',
          fault: { kind: 'hang' },
          lifetime: 'once',
        })
        const heldA = settle(callBearer('a'))
        const heldB = settle(callBearer('b'))
        try {
          await arrived(server, '?client_id=a', a.id)
          await arrived(server, '?client_id=b', b.id)

          await request(server).delete('/device/register/a').set('Authorization', 'Bearer rat-a').expect(204)

          expect(await Promise.race([heldA, wait(2000).then(() => 'still held')])).toBe('ECONNRESET')
          expect(await Promise.race([heldB, wait(100).then(() => 'still held')])).toBe('still held')
          expect(probe.calls).toBe(0)

          await request(server).post('/__fake/reset?client_id=b').expect(204)
          expect(await heldB).toBe('ECONNRESET')
        } finally {
          await request(server).post('/__fake/reset').expect(204)
          await Promise.all([heldA, heldB])
        }
      }
    )

    describe('on a pipelined connection', () => {
      const pipelined = async (steps: unknown[]) => {
        await setScenario({ route: 'probe_bearer', client_id: 'a', sequence: steps })
        const { port } = server.address() as { port: number }
        const socket: Socket = connect(port, '127.0.0.1')
        const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()))
        socket.on('error', () => undefined)
        const requestLine = `GET /__probe/bearer HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer ${tokenFor('a')}\r\n\r\n`
        socket.write(requestLine + requestLine)
        return { socket, closed }
      }
      const bothArrived = async () => {
        const deadline = Date.now() + 2000
        while ((await log('?client_id=a')).requests.length < 2) {
          if (Date.now() > deadline) throw new Error('the pipelined calls never arrived')
          await wait(5)
        }
      }

      it('does not run a delayed handler queued behind a held call after the client leaves', async () => {
        const { socket, closed } = await pipelined([{ kind: 'hang' }, { kind: 'latency', ms: 300 }])
        try {
          await bothArrived()
          socket.destroy()
          await closed
          await wait(600)
          expect(probe.calls).toBe(0)
        } finally {
          socket.destroy()
        }
      })

      it('closes the connection for a dropped call queued behind a held call', async () => {
        const { socket, closed } = await pipelined([{ kind: 'hang' }, drop])
        try {
          await Promise.race([
            closed,
            wait(2000).then(() => {
              throw new Error('the connection stayed open')
            }),
          ])
          expect(socket.destroyed).toBe(true)
          expect(probe.calls).toBe(0)
        } finally {
          socket.destroy()
        }
      })
    })

    it('a full reset ends every delayed and hung call without running a handler', async () => {
      const a = await setScenario({
        route: 'probe_bearer',
        client_id: 'a',
        fault: { kind: 'latency', ms: 60_000 },
        lifetime: 'once',
      })
      const b = await setScenario({ route: 'probe_bearer', client_id: 'b', fault: { kind: 'hang' }, lifetime: 'once' })
      const heldA = settle(callBearer('a'))
      const heldB = settle(callBearer('b'))
      await arrived(server, '?client_id=a', a.id)
      await arrived(server, '?client_id=b', b.id)

      await request(server).post('/__fake/reset').expect(204)

      expect(await heldA).toBe('ECONNRESET')
      expect(await heldB).toBe('ECONNRESET')
      expect(probe.calls).toBe(0)
    })

    it('shutdown ends a held call instead of waiting out the cap', async () => {
      const second = await createTestApp()
      let closed = false
      const secondServer = second.getHttpServer()
      const call = request(secondServer).get('/device/jwk')
      try {
        const view = (
          await request(secondServer)
            .put('/__fake/scenarios')
            .send({ route: 'jwks', global: true, fault: { kind: 'hang' }, lifetime: 'once' })
            .expect(200)
        ).body as View
        const held = settle(call)
        await arrived(secondServer, '?unattributed=true', view.id)

        await second.close()
        closed = true
        expect(await held).toBe('ECONNRESET')
      } finally {
        call.abort()
        if (!closed) await second.close()
      }
    })

    describe('discovery and JWKS', () => {
      const discovery = '/device/.well-known/openid-configuration'

      it('discovery: a dropped call and a 503 are transient, then the real document is served', async () => {
        await setScenario({ route: 'discovery', global: true, sequence: [drop, f503] })
        expect(await settle(request(server).get(discovery))).toBe('ECONNRESET')
        expect(await settle(request(server).get(discovery))).toBe(503)

        const res = await request(server).get(discovery)
        const body = res.body as { issuer: string; jwks_uri: string }
        expect(res.status).toBe(200)
        expect(body.issuer.endsWith('/device/')).toBe(true)
        expect(new URL(body.jwks_uri).pathname).toBe('/device/jwk')
      })

      it('discovery: a 400 is answered as an empty 400, then discovery works', async () => {
        await setScenario({ route: 'discovery', global: true, fault: { status: 400 }, lifetime: 'once' })
        const failed = await request(server).get(discovery)
        expect(failed.status).toBe(400)
        expect(failed.text).toBe('')
        expect((await request(server).get(discovery)).status).toBe(200)
      })

      it('JWKS: the third call after a drop and a 503 returns the real key set', async () => {
        const unfaulted = (await request(server).get('/device/jwk').expect(200)).body as { keys: unknown[] }
        expect(unfaulted.keys.length).toBeGreaterThan(0)
        await setScenario({ route: 'jwks', global: true, sequence: [drop, f503] })
        expect(await settle(request(server).get('/device/jwk'))).toBe('ECONNRESET')
        expect(await settle(request(server).get('/device/jwk'))).toBe(503)

        const res = await request(server).get('/device/jwk')
        expect(res.status).toBe(200)
        expect(res.body).toEqual(unfaulted)
      })
    })

    describe('with a 200 ms cap', () => {
      let capped: NestExpressApplication
      let cappedServer: Server

      beforeAll(async () => {
        capped = await createTestApp({
          imports: [ProbeModule],
          customize: (builder) => builder.overrideProvider(MAX_HOLD_MS).useValue(200),
        })
        cappedServer = capped.getHttpServer()
      })

      afterAll(async () => {
        await capped.close()
      })

      beforeEach(async () => {
        await request(cappedServer).post('/__fake/reset').expect(204)
      })

      it('ends a hang at the cap by destroying the socket', async () => {
        await request(cappedServer)
          .put('/__fake/scenarios')
          .send({ route: 'probe_bearer', global: true, fault: { kind: 'hang' }, lifetime: 'once' })
          .expect(200)

        const started = Date.now()
        const outcome = await settle(
          request(cappedServer)
            .get('/__probe/bearer')
            .set('Authorization', `Bearer ${tokenFor('a')}`)
        )
        const elapsed = Date.now() - started

        expect(outcome).toBe('ECONNRESET')
        expect(elapsed).toBeGreaterThanOrEqual(180)
        expect(elapsed).toBeLessThan(2000)
      })

      it('refuses a latency above the cap and sets nothing', async () => {
        const res = await request(cappedServer)
          .put('/__fake/scenarios')
          .send({ route: 'probe_bearer', global: true, fault: { kind: 'latency', ms: 201 }, lifetime: 'once' })
        expect(res.status).toBe(400)
        expect((res.body as ErrorBody).error_description).toContain('1 to 200')
        const { scenarios } = (await request(cappedServer).get('/__fake/scenarios')).body as { scenarios: View[] }
        expect(scenarios).toEqual([])
      })
    })
  })
})
