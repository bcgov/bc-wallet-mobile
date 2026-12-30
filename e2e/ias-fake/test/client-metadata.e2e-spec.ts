import type { KeyObject } from 'node:crypto'
import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { CryptoService } from '../src/app/crypto/services/crypto.service.js'
import { AppConfig } from '../src/config/app-config.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001'
const T0 = new Date('2030-06-15T01:30:00Z')

// The app's BCSCCardProcess (bc-wallet-mobile packages/bcsc-core/src/NativeBcscCore.ts), minus `None`.
const PHOTO = 'IDIM L3 Remote BCSC Photo Identity Verification'
const NON_PHOTO = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const NON_BCSC = 'IDIM L3 Remote Non-BCSC Identity Verification'
const APP_PROCESSES = [PHOTO, NON_PHOTO, NON_BCSC]

// Every property a client may carry.
const CLIENT_KEYS = [
  'client_ref_id',
  'client_name',
  'client_uri',
  'application_type',
  'initiate_login_uri',
  'client_description',
  'policy_uri',
  'claims_description',
  'service_listing_sort_order',
  'suppress_confirmation_info',
  'suppress_bookmark_prompt',
  'allowed_identification_processes',
  'bc_address',
  'credential_types_accepted',
]

type Discovery = {
  issuer: string
  token_endpoint: string
  device_authorization_endpoint: string
  registration_endpoint: string
  client_metadata_endpoint: string
  account_endpoint: string
}
type TokenBody = { access_token: string; refresh_token: string }
type Registration = { client_id: string; registration_access_token: string }
type Client = Record<string, unknown>
type Entry = { route: string; path: string; status: number | null }
type Device = { clientId: string; registrationToken: string; key: KeyObject }

const KEYS = [DEVICE_KEY_A, DEVICE_KEY_B]
const privateKeys = KEYS.map((jwk) => createPrivateKey({ key: jwk, format: 'jwk' }))

// What the app's ClientMetadata (useMetadataApi.tsx) types, written out from it.
const REQUIRED: Record<string, string> = {
  client_ref_id: 'string',
  client_name: 'string',
  client_uri: 'string',
  application_type: 'string',
  claims_description: 'string',
  suppress_confirmation_info: 'boolean',
  suppress_bookmark_prompt: 'boolean',
  allowed_identification_processes: 'array',
  bc_address: 'boolean',
}
const OPTIONAL: Record<string, string> = {
  initiate_login_uri: 'string',
  client_description: 'string',
  policy_uri: 'string',
  service_listing_sort_order: 'number',
}
const typeOf = (value: unknown) => (Array.isArray(value) ? 'array' : typeof value)

const PINNED = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'BC Services Card Account',
    processes: [PHOTO, NON_PHOTO, NON_BCSC],
    order: undefined,
    bcAddress: false,
    optional: ['initiate_login_uri'],
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    name: 'Sample Service Alpha',
    processes: [PHOTO, NON_PHOTO, NON_BCSC],
    order: 1,
    bcAddress: false,
    optional: ['client_description', 'initiate_login_uri', 'policy_uri', 'service_listing_sort_order'],
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Sample Service Bravo',
    processes: [PHOTO, NON_PHOTO],
    order: 2,
    bcAddress: true,
    optional: ['client_description', 'service_listing_sort_order'],
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    name: 'Sample Service Charlie',
    processes: [PHOTO],
    order: 3,
    bcAddress: false,
    optional: ['initiate_login_uri', 'policy_uri', 'service_listing_sort_order'],
  },
]

describe('client metadata (e2e)', () => {
  let app: NestExpressApplication
  let overrideApp: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let metadataPath: string

  const discoveryOf = async (target: NestExpressApplication) =>
    (await request(target.getHttpServer()).get(DISCOVERY)).body as Discovery

  beforeAll(async () => {
    app = await createTestApp()
    overrideApp = await createTestApp({
      customize: (builder) =>
        builder
          .overrideProvider(AppConfig)
          .useValue(AppConfig.fromEnv({ PUBLIC_BASE_URL: 'https://ias.example.test/' })),
    })
    server = app.getHttpServer()
    discovery = await discoveryOf(app)
    metadataPath = new URL(discovery.client_metadata_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
    await overrideApp.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    await request(overrideApp.getHttpServer()).post('/__fake/reset').expect(204)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  // Only Date is replaced, so sockets and supertest keep running on real timers.
  const setClock = (at: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
  }

  const clientAssertion = (target: Discovery, device: Device) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS512' })
      .setIssuer(device.clientId)
      .setSubject(device.clientId)
      .setAudience(target.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .sign(device.key)

  // Registers through the endpoint, so the registration access token is a real one.
  const register = async (target: NestExpressApplication, keyIndex = 0): Promise<Device> => {
    const res = await request(target.getHttpServer())
      .post(new URL((await discoveryOf(target)).registration_endpoint).pathname)
      .send({
        client_name: 'Pixel 9',
        redirect_uris: ['http://localhost:8080/'],
        grant_types: ['authorization_code'],
        token_endpoint_auth_method: 'private_key_jwt',
        jwks: { keys: [androidShapedJwk(KEYS[keyIndex], `kid-${keyIndex}`)] },
        device_info: 'eyJhbGciOiJub25lIn0.eyJhdHRlc3RhdGlvbiI6ImEifQ.',
        application_type: 'native',
      })
      .expect(201)
    const body = res.body as Registration
    return { clientId: body.client_id, registrationToken: body.registration_access_token, key: privateKeys[keyIndex] }
  }

  const tokenRequest = async (target: NestExpressApplication, device: Device, fields: Record<string, string>) => {
    const found = await discoveryOf(target)
    return request(target.getHttpServer())
      .post(new URL(found.token_endpoint).pathname)
      .type('form')
      .send({
        client_id: device.clientId,
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: await clientAssertion(found, device),
        ...fields,
      })
  }

  const issue = async (target: NestExpressApplication, device: Device): Promise<TokenBody> => {
    const code = (
      await request(target.getHttpServer())
        .post(new URL((await discoveryOf(target)).device_authorization_endpoint).pathname)
        .type('form')
        .send({ client_id: device.clientId, card_serial_number: SHAGGY.csn, birth_date: SHAGGY.birthdate })
        .expect(200)
    ).body as { device_code: string; user_code: string }
    await request(target.getHttpServer())
      .post(`/test/idv/v1/verifications/${code.user_code}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)
    const res = await tokenRequest(target, device, {
      grant_type: DEVICE_CODE_GRANT,
      device_code: code.device_code,
      code: code.user_code,
    })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const refresh = async (device: Device, refreshToken: string): Promise<TokenBody> => {
    const res = await tokenRequest(app, device, { grant_type: 'refresh_token', refresh_token: refreshToken })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const get = (bearer?: string, host?: string, target = app, path = metadataPath) => {
    const req = request(target.getHttpServer()).get(path)
    if (bearer !== undefined) req.set('Authorization', `Bearer ${bearer}`)
    if (host !== undefined) req.set('Host', host)
    return req
  }

  const clientsOf = (res: request.Response): Client[] => {
    expect(res.status).toBe(200)
    return (res.body as { clients: Client[] }).clients
  }

  const log = async (clientId: string) =>
    ((await request(server).get(`/__fake/requests?client_id=${clientId}`)).body as { requests: Entry[] }).requests

  const expectBearerError = (res: request.Response, error: string, description: string) => {
    expect(res.status).toBe(401)
    expect(res.headers['content-type']).toMatch(/^application\/json/)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers.pragma).toBe('no-cache')
    expect(res.body).toEqual({ error, error_description: description })
    expect(res.headers['www-authenticate']).toBe(
      `Bearer realm="openidconnect", error="${error}", error_description="${description}"`
    )
  }

  describe('the response', () => {
    it('is {clients: [...]} whose entries have the fields the app reads and no other', async () => {
      const device = await register(app)
      const res = await get((await issue(app, device)).access_token)

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(Object.keys(res.body as object)).toEqual(['clients'])
      const clients = clientsOf(res)
      expect(clients.length).toBeGreaterThan(0)
      for (const client of clients) {
        for (const [key, type] of Object.entries(REQUIRED)) expect(typeOf(client[key]), key).toBe(type)
        for (const [key, type] of Object.entries(OPTIONAL)) {
          if (key in client) expect(typeOf(client[key]), key).toBe(type)
        }
        for (const key of Object.keys(client)) expect(CLIENT_KEYS, key).toContain(key)
        expect(client.credential_types_accepted).toEqual(['app'])
        for (const process of client.allowed_identification_processes as string[]) {
          expect(APP_PROCESSES).toContain(process)
        }
      }
      expect(new Set(clients.map((client) => client.client_ref_id)).size).toBe(clients.length)
    })

    it('carries the no-cache headers and no Last-Modified', async () => {
      const device = await register(app)
      const res = await get((await issue(app, device)).access_token)

      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-cache, no-store, max-age=0, must-revalidate')
      expect(res.headers.pragma).toBe('no-cache')
      expect(res.headers.expires).toBe('0')
      expect(res.headers['last-modified']).toBeUndefined()
    })

    it('pins each client by id to its name, processes, sort order, bc_address and optional fields', async () => {
      const device = await register(app)
      const clients = clientsOf(await get((await issue(app, device)).access_token))

      // The app sorts by service_listing_sort_order, so wire order is free.
      expect(clients.map((client) => client.client_ref_id).sort()).toEqual(PINNED.map(({ id }) => id).sort())
      for (const pinned of PINNED) {
        const client = clients.find((candidate) => candidate.client_ref_id === pinned.id)
        expect(client, pinned.name).toMatchObject({
          client_name: pinned.name,
          allowed_identification_processes: pinned.processes,
          bc_address: pinned.bcAddress,
          application_type: 'web',
        })
        expect(client?.service_listing_sort_order).toBe(pinned.order)
        const present = Object.keys(client ?? {}).filter((key) => key in OPTIONAL)
        expect(present.sort()).toEqual(pinned.optional)
      }
    })

    it('is the same list for two clients and for a client registered after a reset', async () => {
      const first = await register(app, 0)
      const second = await register(app, 1)
      const forFirst = clientsOf(await get((await issue(app, first)).access_token, 'localhost:3000'))
      const forSecond = clientsOf(await get((await issue(app, second)).access_token, 'localhost:3000'))
      expect(forSecond).toEqual(forFirst)

      await request(server).post('/__fake/reset').expect(204)
      const third = await register(app, 0)
      expect(clientsOf(await get((await issue(app, third)).access_token, 'localhost:3000'))).toEqual(forFirst)
    })
  })

  describe('discovery', () => {
    it('is served at the path client_metadata_endpoint advertises', async () => {
      expect(metadataPath).toBe('/device/clients/metadata')
      expect(new URL(discovery.client_metadata_endpoint).origin).toBe(new URL(discovery.issuer).origin)
      const device = await register(app)
      expect((await get((await issue(app, device)).access_token)).status).toBe(200)
    })
  })

  describe('the account client', () => {
    it.each(['10.0.2.2:3000', 'localhost:3000'])(
      'is the one client whose client_uri is account_endpoint + "/", on host %s',
      async (host) => {
        const device = await register(app)
        const advertised = (await request(server).get(DISCOVERY).set('Host', host)).body as Discovery
        const clients = clientsOf(await get((await issue(app, device)).access_token, host))

        const account = clients.filter((client) => client.client_uri === `${advertised.account_endpoint}/`)
        expect(account).toHaveLength(1)
        expect(account[0].client_uri).toBe(`http://${host}/account/`)
        const login = new URL(account[0].initiate_login_uri as string)
        expect(login.origin).toBe(`http://${host}`)
        expect(login.search).toBe('')
      }
    )

    it('follows PUBLIC_BASE_URL over the request host', async () => {
      const overridden = await discoveryOf(overrideApp)
      const device = await register(overrideApp)
      const { access_token } = await issue(overrideApp, device)
      const res = await get(
        access_token,
        '10.0.2.2:3000',
        overrideApp,
        new URL(overridden.client_metadata_endpoint).pathname
      )

      const account = clientsOf(res).filter((client) => client.client_uri === `${overridden.account_endpoint}/`)
      expect(account).toHaveLength(1)
      expect(account[0].client_uri).toBe('https://ias.example.test/account/')
      const login = new URL(account[0].initiate_login_uri as string)
      expect(login.origin).toBe('https://ias.example.test')
      expect(login.search).toBe('')
    })
  })

  describe('the Services tab', () => {
    it('lists at least one service for each card process, and never the account client', async () => {
      const device = await register(app)
      const host = '10.0.2.2:3000'
      const advertised = (await request(server).get(DISCOVERY).set('Host', host)).body as Discovery
      const clients = clientsOf(await get((await issue(app, device)).access_token, host))
      // The app's useFilterServiceClients: no sort order means hidden unless saved; then the card process.
      const listed = clients.filter((client) => client.service_listing_sort_order != null)

      for (const process of APP_PROCESSES) {
        const forProcess = listed.filter((client) =>
          (client.allowed_identification_processes as string[]).includes(process)
        )
        expect(forProcess.length, process).toBeGreaterThanOrEqual(1)
      }
      expect(listed.filter((client) => client.bc_address === true).length).toBeGreaterThanOrEqual(1)
      expect(listed.map((client) => client.client_uri)).not.toContain(`${advertised.account_endpoint}/`)
      expect(listed.map((client) => client.client_ref_id)).not.toContain(ACCOUNT_ID)
    })

    it('has at least three sample services', async () => {
      const device = await register(app)
      const clients = clientsOf(await get((await issue(app, device)).access_token, '10.0.2.2:3000'))
      expect(clients.filter((client) => client.service_listing_sort_order != null).length).toBeGreaterThanOrEqual(3)
    })

    it.each([
      ['10.0.2.2:3000', 'http://10.0.2.2:3000'],
      ['localhost:3000', 'http://localhost:3000'],
      ['10.0.2.2:3000', 'https://ias.example.test'],
    ])(
      'keeps samples on .example.test and every login link on the request base (host %s, base %s)',
      async (host, base) => {
        const target = base.startsWith('https') ? overrideApp : app
        const device = await register(target)
        const path = new URL((await discoveryOf(target)).client_metadata_endpoint).pathname
        const clients = clientsOf(await get((await issue(target, device)).access_token, host, target, path))

        for (const client of clients) {
          const name = String(client.client_name)
          if (client.client_ref_id === ACCOUNT_ID) {
            expect(client.client_uri, name).toBe(`${base}/account/`)
          } else {
            for (const key of ['client_uri', 'policy_uri'] as const) {
              const value = client[key]
              if (value === undefined && key === 'policy_uri') continue
              expect(new URL(value as string).hostname, `${name} ${key}`).toMatch(/\.example\.test$/)
            }
          }
          if (client.initiate_login_uri !== undefined)
            expect(client.initiate_login_uri, name).toBe(`${base}/login/initiate`)
        }
        expect(clients.some((client) => client.initiate_login_uri !== undefined)).toBe(true)
      }
    )
  })

  describe('bearers', () => {
    it('answers unauthorized without a bearer', async () => {
      const res = await get()
      const { error_description: description } = res.body as { error_description?: unknown }
      expect(typeof description === 'string' && description.trim().length > 0).toBe(true)
      expectBearerError(res, 'unauthorized', description as string)
    })

    it('answers invalid_token for junk, a refresh token, a forged JWT and a registration access token', async () => {
      const device = await register(app)
      const issued = await issue(app, device)
      const now = Math.floor(Date.now() / 1000)
      const forged = await app.get(CryptoService).sign({
        azp: device.clientId,
        sub: device.clientId,
        iss: discovery.issuer,
        iat: now,
        exp: now + 3600,
        jti: randomUUID(),
      })

      for (const bearer of ['not-a-jwt', issued.refresh_token, forged, device.registrationToken]) {
        expectBearerError(await get(bearer), 'invalid_token', 'Invalid access token')
      }
      expect((await get(issued.access_token)).status).toBe(200)
    })

    it('dies at the exact exp, and a refreshed token answers', async () => {
      setClock(T0)
      const device = await register(app)
      const issued = await issue(app, device)
      expect((await get(issued.access_token)).status).toBe(200)

      setClock(new Date(T0.getTime() + 3599_000))
      expect((await get(issued.access_token)).status).toBe(200)

      setClock(new Date(T0.getTime() + 3600_000))
      expectBearerError(await get(issued.access_token), 'invalid_token', 'Invalid access token')

      const renewed = await refresh(device, issued.refresh_token)
      expect((await get(renewed.access_token)).status).toBe(200)
    })
  })

  describe('request log and scenarios', () => {
    const put = (body: Record<string, unknown>) => request(server).put('/__fake/scenarios').send(body)

    it('logs the call as client_metadata, attributed to the client of the token', async () => {
      const device = await register(app)
      await get((await issue(app, device)).access_token)

      expect((await log(device.clientId)).filter((entry) => entry.route === 'client_metadata')).toMatchObject([
        { path: metadataPath, status: 200 },
      ])
    })

    it('fires a raw fault once for its own client only, then answers', async () => {
      const first = await register(app, 0)
      const second = await register(app, 1)
      const firstToken = (await issue(app, first)).access_token
      const secondToken = (await issue(app, second)).access_token

      await put({
        route: 'client_metadata',
        client_id: first.clientId,
        fault: { status: 503 },
        lifetime: 'once',
      }).expect(200)
      expect((await get(secondToken)).status).toBe(200)
      expect((await get(firstToken)).status).toBe(503)
      expect((await get(firstToken)).status).toBe(200)
    })

    // The app refreshes and replays a 401 on this route once, so the fault must survive the refresh.
    it('takes login_rejected_401 by name across a refresh, and then answers', async () => {
      const device = await register(app)
      const issued = await issue(app, device)
      await put({
        route: 'client_metadata',
        client_id: device.clientId,
        fault: 'login_rejected_401',
        lifetime: { calls: 2 },
      }).expect(200)

      const first = await get(issued.access_token)
      expect(first.status).toBe(401)
      expect((first.body as { error: string }).error).toBe('login_rejected_401')

      const renewed = await refresh(device, issued.refresh_token)
      const replay = await get(renewed.access_token)
      expect(replay.status).toBe(401)
      expect((replay.body as { error: string }).error).toBe('login_rejected_401')
      expect((await get(renewed.access_token)).status).toBe(200)
    })

    it('refuses a catalogue name the app does not handle on this route', async () => {
      const device = await register(app)
      await put({
        route: 'client_metadata',
        client_id: device.clientId,
        fault: 'card_expired',
        lifetime: 'once',
      }).expect(400)
    })
  })
})
