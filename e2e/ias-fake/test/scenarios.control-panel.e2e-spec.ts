import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { FAULT_CATALOGUE } from '../src/app/scenarios/fault-catalogue.js'
import { RouteCatalogService } from '../src/app/scenarios/services/route-catalog.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

type ClientRow = { client_id: string; client_name: string | null; enrolled: boolean; last_call: string | null }
type Catalogue = { routes: { route: string; faults: { name: string; status: number }[] }[] }
type Registration = { client_id: string; registration_access_token: string; registration_client_uri: string }
type LogBody = { requests: { time: string; route: string }[] }
type ErrorBody = { error: string; error_description?: string }

const JSON_UTF8 = 'application/json; charset=utf-8'
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('control panel read views (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

  const register = async (name: string | undefined): Promise<Registration> => {
    const res = await request(server)
      .post('/device/register')
      .set('Content-Type', JSON_UTF8)
      .send(
        JSON.stringify({
          ...(name === undefined ? {} : { client_name: name }),
          redirect_uris: ['http://localhost:8080/'],
          grant_types: ['authorization_code'],
          token_endpoint_auth_method: 'private_key_jwt',
          jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'kid-a')] },
          application_type: 'native',
        })
      )
    expect(res.status).toBe(201)
    return res.body as Registration
  }
  const callWithToken = (registration: Registration) =>
    request(server)
      .get(new URL(registration.registration_client_uri).pathname)
      .set('Authorization', `Bearer ${registration.registration_access_token}`)
      .expect(200)
  const clients = async () =>
    ((await request(server).get('/__fake/clients').expect(200)).body as { clients: ClientRow[] }).clients
  const catalogue = async () => (await request(server).get('/__fake/catalogue').expect(200)).body as Catalogue
  const bindToIdentity = (clientId: string, status: DeviceCodeStatus) =>
    app.get(DeviceCodeStore).save({
      deviceCode: `dc-${clientId}-${status}`,
      userCode: `UC${clientId.slice(0, 6)}${status}`.toUpperCase(),
      clientId,
      identityId: 'shaggy',
      status,
      expiresAt: new Date(Date.now() + 3_600_000),
    })

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  describe('GET /__fake/clients', () => {
    it('lists a registered client with its name, not enrolled and with no call', async () => {
      const a = await register('Pixel 9')
      expect(await clients()).toEqual([
        { client_id: a.client_id, client_name: 'Pixel 9', enrolled: false, last_call: null },
      ])
    })

    it('reports the time of the newest logged call as last_call', async () => {
      const a = await register('Pixel 9')
      await callWithToken(a)
      await sleep(5)
      await callWithToken(a)
      const log = (await request(server).get(`/__fake/requests?client_id=${a.client_id}`)).body as LogBody
      expect(log.requests).toHaveLength(2)
      expect((await clients())[0].last_call).toBe(log.requests[0].time)
      expect(log.requests[0].time > log.requests[1].time).toBe(true)
    })

    it('orders by newest call, then clients with no call in registration order', async () => {
      const a = await register('A')
      const b = await register('B')
      const c = await register('C')
      const d = await register('D')
      await callWithToken(c)
      await sleep(5)
      await callWithToken(a)
      expect((await clients()).map((row) => row.client_id)).toEqual([a, c, b, d].map((r) => r.client_id))
    })

    it('answers a null client_name when the client sent none', async () => {
      const a = await register(undefined)
      app.get(ClientStore).save({
        clientId: 'no-name',
        registrationAccessToken: 'rat',
        metadata: { client_name: 42 },
        jwks: { keys: [] },
        createdAt: new Date(),
      })
      const rows = await clients()
      expect(rows.map((row) => [row.client_id, row.client_name])).toEqual([
        [a.client_id, null],
        ['no-name', null],
      ])
    })

    it.each([
      [DeviceCodeStatus.Approved, true],
      [DeviceCodeStatus.Completed, true],
      [DeviceCodeStatus.Pending, false],
      [DeviceCodeStatus.Denied, false],
    ])('reports enrolled for a device code that is %s: %s', async (status, enrolled) => {
      const a = await register('Pixel 9')
      bindToIdentity(a.client_id, status)
      expect((await clients())[0].enrolled).toBe(enrolled)
    })

    it('gives each row exactly the four keys, with no token, key, device info or identity', async () => {
      const a = await register('Pixel 9')
      bindToIdentity(a.client_id, DeviceCodeStatus.Approved)
      const res = await request(server).get('/__fake/clients')
      const [row] = (res.body as { clients: ClientRow[] }).clients
      expect(Object.keys(row).sort()).toEqual(['client_id', 'client_name', 'enrolled', 'last_call'])
      expect(res.text).not.toContain(a.registration_access_token)
      expect(res.text).not.toContain('shaggy')
      expect(res.text).not.toContain('kid-a')
    })

    it('removes a client on a reset of that client and keeps the other', async () => {
      const a = await register('A')
      const b = await register('B')
      await request(server).post(`/__fake/reset?client_id=${a.client_id}`).expect(204)
      expect((await clients()).map((row) => row.client_id)).toEqual([b.client_id])
    })

    it('returns a script-shaped client_name verbatim as JSON', async () => {
      const name = '<img src=x onerror=alert(1)>'
      await register(name)
      const res = await request(server).get('/__fake/clients')
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect((res.body as { clients: ClientRow[] }).clients[0].client_name).toBe(name)
    })
  })

  describe('GET /__fake/catalogue', () => {
    const put = (route: string, clientId: string, fault: string) =>
      request(server).put('/__fake/scenarios').send({ route, client_id: clientId, fault, lifetime: 'sticky' })

    it('lists the routes of the booted app and the faults of the fault catalogue, and nothing else', async () => {
      const { routes } = await catalogue()
      expect(routes.map((entry) => entry.route)).toEqual(app.get(RouteCatalogService).names())
      const listed = new Set(routes.flatMap((entry) => entry.faults.map((fault) => fault.name)))
      expect([...listed].sort()).toEqual([...FAULT_CATALOGUE.keys()].sort())
    })

    // What PUT does with a name on a route, against what the catalogue says; undefined when they agree.
    const disagreement = async (route: string, name: string, listedStatus: number | undefined) => {
      const res = await put(route, 'matrix-client', name)
      const body = res.body as ErrorBody & { fault?: { status: number } }
      if (listedStatus === undefined) {
        return res.status === 400 && body.error === 'invalid_request' ? undefined : `${route}/${name}: ${res.status}`
      }
      return res.status === 200 && body.fault?.status === listedStatus ? undefined : `${route}/${name}: ${res.status}`
    }

    it('agrees with what PUT /__fake/scenarios accepts and refuses, for every route and fault name', async () => {
      const { routes } = await catalogue()
      const disagreements: (string | undefined)[] = []
      for (const { route, faults } of routes) {
        const listed = new Map(faults.map((fault) => [fault.name, fault.status]))
        for (const name of FAULT_CATALOGUE.keys()) disagreements.push(await disagreement(route, name, listed.get(name)))
      }
      expect(disagreements.filter(Boolean)).toEqual([])
    }, 120_000)

    it('refuses a route the catalogue does not list, and lists a module-local one', async () => {
      const { routes } = await catalogue()
      expect(routes.map((entry) => entry.route)).not.toContain('no_such_route')
      expect(routes.map((entry) => entry.route)).toContain('cardtap_pairings_delete')
      expect((await put('no_such_route', 'matrix-client', 'rate_limited')).status).toBe(400)
    })

    it('reports known faults and statuses for token, device_authorization and cardtap_status', async () => {
      const { routes } = await catalogue()
      const faultsOf = (route: string) => routes.find((entry) => entry.route === route)?.faults ?? []
      expect(faultsOf('token')).toEqual(
        expect.arrayContaining([
          { name: 'authorization_pending', status: 400 },
          { name: 'rate_limited', status: 429 },
        ])
      )
      expect(faultsOf('token').map((fault) => fault.name)).not.toContain('card_expired')
      expect(faultsOf('device_authorization')).toContainEqual({ name: 'birthdate_lockout', status: 503 })
      expect(faultsOf('cardtap_status')).toContainEqual({ name: 'outage', status: 200 })
    })
  })

  it('never logs a call to a control panel path', async () => {
    await request(server).get('/__fake/clients').expect(200)
    await request(server).get('/__fake/catalogue').expect(200)
    const unattributed = (await request(server).get('/__fake/requests?unattributed=true')).body as LogBody
    expect(unattributed.requests).toEqual([])
  })
})
