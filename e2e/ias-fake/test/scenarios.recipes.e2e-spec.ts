import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { VERSIONS } from '../src/app/cardtap/services/cardtap.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { violations } from './drift/schemas.js'
import { createTestApp } from './support/app.js'

const STATUS_PATH = '/cardtap/v3/status/ios/mobile_card'
const FIVE_MINUTES_MS = 5 * 60_000
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const COMPACT_JWS = /^[\w-]+\.[\w-]+\.[\w-]+$/
const COMPACT_JWE = /^([\w-]+\.){4}[\w-]+$/
const SIT_CONTACT_LINK = 'https://idsit.gov.bc.ca/static/help/contact-us.html'
const A = 'client-a'
const B = 'client-b'

type Listing = { scenarios: unknown[] }
type StatusBody = Record<string, unknown> & { status: string; statusMessage?: string; contactLink: string }

// The bodies are the recipes in docs/develop.md, so a change to one needs the other.
const OUTAGE = { route: 'cardtap_status', global: true, fault: 'outage', lifetime: 'sticky' }
const CLOCK_SKEW = {
  route: 'cardtap_status',
  global: true,
  fault: { kind: 'date_skew', minutes: 10 },
  lifetime: 'sticky',
}
const BIRTHDATE_LOCKOUT = { route: 'device_authorization', fault: 'birthdate_lockout', lifetime: 'sticky' }
const TOKEN_HEADERS = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
const FLAKY_TOKEN = {
  route: 'token',
  sequence: [
    { status: 503, headers: TOKEN_HEADERS },
    { status: 503, headers: TOKEN_HEADERS },
  ],
}

// The native code builds the body by hand, unencoded and in this order.
const form = (pairs: [string, string][]) => pairs.map(([key, value]) => `${key}=${value}`).join('&')
const offsetMs = (res: request.Response) => Date.parse(res.headers.date) - Date.now()

describe('scenario recipes (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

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

  const put = (body: object) => request(server).put('/__fake/scenarios').send(body)
  const status = (host?: string) => {
    const req = request(server).get(STATUS_PATH)
    return host === undefined ? req : req.set('Host', host)
  }

  describe('presets', () => {
    it('are gone: the list and apply endpoints answer 404 and store nothing', async () => {
      const list = await request(server).get('/__fake/presets')
      const apply = await request(server).post('/__fake/presets/outage').send({ global: true })

      for (const res of [list, apply]) {
        expect(res.status).toBe(404)
        expect(res.body).toEqual({ error: 'not_implemented' })
      }
      const stored = (await request(server).get('/__fake/scenarios')).body as Listing
      expect(stored.scenarios).toEqual([])
    })
  })

  describe('outage', () => {
    it('reports unavailable from any host, with the fixed SIT contact link and the real version fields', async () => {
      const normal = (await status()).body as StatusBody
      await put(OUTAGE).set('Host', 'localhost:3000').expect(200)

      const res = await status('10.0.2.2:3000')
      const body = res.body as StatusBody

      expect(res.status).toBe(200)
      expect(violations('ServerStatusResponseData', body)).toEqual([])
      expect(body.status).toBe('unavailable')
      expect(body.statusMessage).toEqual(expect.any(String))
      expect(body.statusMessage).not.toBe('')
      expect(Math.abs(offsetMs(res))).toBeLessThan(3000)
      expect(body.contactLink).toBe(SIT_CONTACT_LINK)
      expect(JSON.stringify(body)).not.toMatch(/10\.0\.2\.2|localhost/)
      expect(body).toMatchObject(VERSIONS)
      expect(body.service).toBe(normal.service)
      for (const field of Object.keys(VERSIONS)) expect(body[field]).toEqual(normal[field])
    })

    it('keeps the default versions whatever the control API has set', async () => {
      await request(server)
        .put('/__fake/app-versions')
        .send({ os: 'ios', min_build: 99999, supported_versions: ['5.0.0', '6.0.0'] })
        .expect(200)
      await put(OUTAGE).expect(200)

      // Literals, not VERSIONS: a leak that changed the constant would change the expectation with it.
      expect((await status()).body).toMatchObject({
        status: 'unavailable',
        minVersion: '1',
        minVersionNumber: '1.0.0',
        supportedVersions: ['1.0.0'],
      })
      await request(server).delete('/__fake/scenarios').query({ global: 'true' }).expect(204)

      expect((await status()).body).toMatchObject({
        status: 'ok',
        minVersion: '99999',
        minVersionNumber: '5.0.0',
        supportedVersions: ['5.0.0', '6.0.0'],
      })
    })

    it('stays until cleared, and a global DELETE restores ok', async () => {
      await put(OUTAGE).expect(200)

      for (const _ of [1, 2]) expect((await status()).body).toMatchObject({ status: 'unavailable' })
      await request(server).delete('/__fake/scenarios').query({ global: 'true' }).expect(204)

      expect((await status()).body).toMatchObject({ status: 'ok' })
    })
  })

  describe('clock skew', () => {
    it('answers the status call with a Date the app would refuse', async () => {
      await put(CLOCK_SKEW).expect(200)

      const res = await status()

      expect(res.status).toBe(200)
      expect((res.body as StatusBody).status).toBe('ok')
      expect(Math.abs(offsetMs(res) - 10 * 60_000)).toBeLessThan(3000)
      expect(Math.abs(offsetMs(res))).toBeGreaterThanOrEqual(FIVE_MINUTES_MS)
    })

    it('replaces the outage, which sets the same route', async () => {
      await put(OUTAGE).expect(200)
      await put(CLOCK_SKEW).expect(200)

      expect((await status()).body).toMatchObject({ status: 'ok' })
      expect(((await request(server).get('/__fake/scenarios')).body as Listing).scenarios).toHaveLength(1)
    })
  })

  describe('birthdate lockout', () => {
    const lookup = (clientId: string) =>
      request(server).post('/device/devicecode').type('form').send({
        client_id: clientId,
        card_serial_number: 'C42606379',
        birth_date: '1998-11-14',
      })

    it('locks out card lookups for a client until cleared, and leaves other clients alone', async () => {
      await put({ ...BIRTHDATE_LOCKOUT, client_id: A }).expect(200)

      for (const _ of [1, 2]) {
        const locked = await lookup(A)
        expect(locked.status).toBe(503)
        expect(locked.headers['retry-after']).toBe('600')
        expect(locked.headers['content-type']).toMatch(/^text\/html/)
        expect(locked.text).toContain('<html')
      }
      expect((await lookup(B)).status).toBe(200)

      await request(server).delete('/__fake/scenarios').query({ client_id: A }).expect(204)
      expect((await lookup(A)).status).toBe(200)
    })
  })

  describe('flaky token', () => {
    it('fails the same real grant twice, then issues the tokens', async () => {
      app.get(ClientStore).save({
        clientId: A,
        registrationAccessToken: `rat-${A}`,
        metadata: {},
        jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'device-key-a')] },
        createdAt: new Date('2020-01-02T03:04:05.000Z'),
      })
      const issuer = (
        (await request(server).get('/device/.well-known/openid-configuration')).body as { issuer: string }
      ).issuer
      const lookup = await request(server)
        .post('/device/devicecode')
        .type('form')
        .send({ client_id: A, card_serial_number: 'C42606379', birth_date: '1998-11-14' })
        .expect(200)
      const { device_code: deviceCode, user_code: userCode } = lookup.body as { device_code: string; user_code: string }
      const store = app.get(DeviceCodeStore)
      store.save({ ...(store.get(deviceCode) as DeviceCodeRecord), status: DeviceCodeStatus.Approved })
      const assertion = await new SignJWT({ code: userCode })
        .setProtectedHeader({ alg: 'RS512' })
        .setIssuer(A)
        .setSubject(A)
        .setAudience(issuer)
        .setIssuedAt()
        .setExpirationTime('5m')
        .setJti(randomUUID())
        .sign(createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' }))
      const body = form([
        ['grant_type', DEVICE_CODE_GRANT],
        ['device_code', deviceCode],
        ['code', userCode],
        ['client_id', A],
        ['client_assertion_type', ASSERTION_TYPE],
        ['client_assertion', assertion],
      ])
      const exchange = () => request(server).post('/device/token').type('form').send(body)

      await put({ ...FLAKY_TOKEN, client_id: A }).expect(200)

      const failures = [await exchange(), await exchange()]
      const third = await exchange()

      // The real token route is the reference, so the recipe's literal headers cannot drift from it.
      for (const failed of failures) {
        expect(failed.status).toBe(503)
        expect(failed.headers['cache-control']).toBe(third.headers['cache-control'])
        expect(failed.headers.pragma).toBe(third.headers.pragma)
      }
      expect(third.headers['cache-control']).toBe('no-store')
      expect(third.headers.pragma).toBe('no-cache')
      const tokens = third.body as Record<string, unknown>
      expect(third.status).toBe(200)
      expect(violations('TokenResponse', tokens)).toEqual([])
      expect(tokens.access_token).toMatch(COMPACT_JWS)
      expect(tokens.id_token).toMatch(COMPACT_JWE)
    })
  })
})
