import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { decodeJwt, SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const CACHE = 'no-store, no-cache, must-revalidate, private'
const T0 = new Date('2030-06-15T01:30:00Z')
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

type Discovery = {
  issuer: string
  token_endpoint: string
  device_authorization_endpoint: string
  registration_endpoint: string
  account_endpoint: string
  account_devices_endpoint: string
}
type TokenBody = { access_token: string; refresh_token: string }
type Registration = { device_code: string; user_code: string }
type Issued = TokenBody & { clientId: string; userCode: string }
type Person = { csn: string; birthdate: string }
type Entry = { route: string; path: string; status: number | null; scenario: string | null }

describe('account WebView pages (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let devicesPath: string
  let accountPath: string

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    devicesPath = new URL(discovery.account_devices_endpoint).pathname
    accountPath = new URL(discovery.account_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const setClock = (at: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
  }

  const register = (clientId: string, metadata: Record<string, unknown> = { client_name: `Device ${clientId}` }) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata,
      jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'device-key-a')] },
      createdAt: new Date('2020-01-02T03:04:05.000Z'),
    })

  const tokenRequest = async (fields: Record<string, string>) =>
    request(server)
      .post(new URL(discovery.token_endpoint).pathname)
      .type('form')
      .send({
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: await new SignJWT({})
          .setProtectedHeader({ alg: 'RS512' })
          .setIssuer(fields.client_id)
          .setSubject(fields.client_id)
          .setAudience(discovery.issuer)
          .setIssuedAt()
          .setExpirationTime('5m')
          .setJti(randomUUID())
          .sign(privateKey),
        ...fields,
      })

  const requestCode = async (clientId: string, person: Person): Promise<Registration> =>
    (
      await request(server)
        .post(new URL(discovery.device_authorization_endpoint).pathname)
        .type('form')
        .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })
        .expect(200)
    ).body as Registration

  const decide = (userCode: string, decision: 'APPROVE' | 'DECLINE') =>
    request(server)
      .post(`/test/idv/v1/verifications/${userCode}/decision`)
      .send({
        channel: 'COUNTER',
        decision,
        ...(decision === 'DECLINE' ? { userMessage: 'Photo unclear', internalComment: 'Blurry' } : {}),
      })
      .expect(200)

  const issue = async (clientId: string, person: Person): Promise<Issued> => {
    const code = await requestCode(clientId, person)
    await decide(code.user_code, 'APPROVE')
    const res = await tokenRequest({
      client_id: clientId,
      grant_type: DEVICE_CODE_GRANT,
      device_code: code.device_code,
      code: code.user_code,
    })
    expect(res.status).toBe(200)
    return { ...(res.body as TokenBody), clientId, userCode: code.user_code }
  }

  const refresh = async ({ clientId, refresh_token }: Issued): Promise<TokenBody> => {
    const res = await tokenRequest({ client_id: clientId, grant_type: 'refresh_token', refresh_token })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const enrol = (clientId: string, person: Person, name?: string): Promise<Issued> => {
    register(clientId, name === undefined ? undefined : { client_name: name })
    return issue(clientId, person)
  }

  const get = (path: string, headers: { bearer?: string; host?: string } = {}) => {
    const req = request(server).get(path)
    if (headers.bearer !== undefined) req.set('Authorization', `Bearer ${headers.bearer}`)
    if (headers.host !== undefined) req.set('Host', headers.host)
    return req
  }

  const devices = (headers: { bearer?: string; host?: string } = {}) => get(devicesPath, headers)

  const rows = (res: request.Response): string[] => {
    expect(res.status).toBe(200)
    return res.text.split('\n').filter((line) => line.startsWith('<li>'))
  }

  const listed = (res: request.Response, name: string) => rows(res).filter((row) => row.includes(name))

  // Oldest first; the endpoint answers newest first.
  const log = async (query: Record<string, string>) =>
    ((await request(server).get('/__fake/requests').query(query)).body as { requests: Entry[] }).requests.reverse()

  const expectHtml = (res: request.Response, status: number) => {
    expect(res.status).toBe(status)
    expect(res.headers['content-type']).toMatch(/^text\/html/)
    expect(res.headers['cache-control']).toBe(CACHE)
    expect(res.text).toContain('ias-fake')
  }

  const expectUnauthorized = (res: request.Response) => {
    expectHtml(res, 401)
    expect(res.headers['www-authenticate']).toBeUndefined()
    expect(res.text.trimStart().startsWith('{')).toBe(false)
  }

  describe('the devices page', () => {
    it('answers 200 HTML with the no-store headers, listing the device by its client_name', async () => {
      const { access_token } = await enrol('client-a', SHAGGY, 'Shaggy phone')
      const res = await devices({ bearer: access_token })

      expectHtml(res, 200)
      expect(listed(res, 'Shaggy phone')).toHaveLength(1)
    })

    it('lists only the identity of the token, and marks the caller own row', async () => {
      const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
      await enrol('client-b', SHAGGY, 'Shaggy tablet')
      const c = await enrol('client-c', VELMA, 'Velma phone')

      const shaggy = await devices({ bearer: a.access_token })
      expect(rows(shaggy)).toHaveLength(2)
      expect(listed(shaggy, 'Shaggy phone')[0]).toContain('(this device)')
      expect(listed(shaggy, 'Shaggy tablet')[0]).not.toContain('(this device)')
      expect(listed(shaggy, 'Velma phone')).toEqual([])

      const velma = await devices({ bearer: c.access_token })
      expect(rows(velma)).toHaveLength(1)
      expect(listed(velma, 'Velma phone')).toHaveLength(1)
      expect(listed(velma, 'Shaggy')).toEqual([])
    })

    describe('ownership', () => {
      const pageOf = async (token: string) => devices({ bearer: token })

      it('leaves a client whose only registration is pending off every page', async () => {
        const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
        const c = await enrol('client-c', VELMA, 'Velma phone')
        register('client-b', { client_name: 'Pending tablet' })
        await requestCode('client-b', SHAGGY)

        const shaggy = await pageOf(a.access_token)
        const velma = await pageOf(c.access_token)
        expect(listed(shaggy, 'Pending tablet')).toEqual([])
        expect(listed(velma, 'Pending tablet')).toEqual([])
        expect(listed(shaggy, 'Shaggy phone')).toHaveLength(1)
        expect(listed(velma, 'Velma phone')).toHaveLength(1)
      })

      it('keeps the earlier owner while a later registration is pending or denied', async () => {
        const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
        const b = await enrol('client-b', SHAGGY, 'Shaggy tablet')
        const c = await enrol('client-c', VELMA, 'Velma phone')
        const later = await requestCode('client-a', VELMA)

        for (const state of ['pending', 'denied']) {
          if (state === 'denied') await decide(later.user_code, 'DECLINE')
          const viaTablet = await pageOf(b.access_token)
          expect(listed(viaTablet, 'Shaggy phone')).toHaveLength(1)
          expect(listed(viaTablet, 'Shaggy tablet')).toHaveLength(1)
          expect(listed(await pageOf(a.access_token), 'Shaggy phone')).toHaveLength(1)
          const velma = await pageOf(c.access_token)
          expect(listed(velma, 'Shaggy phone')).toEqual([])
          expect(listed(velma, 'Velma phone')).toHaveLength(1)
        }
      })

      it('moves a device to the identity of a later approved registration, approved or completed', async () => {
        const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
        const b = await enrol('client-b', SHAGGY, 'Shaggy tablet')
        const c = await enrol('client-c', VELMA, 'Velma phone')
        const moved = await issue('client-a', VELMA)

        const expectMoved = async (token: string) => {
          const shaggy = await pageOf(b.access_token)
          expect(listed(shaggy, 'Shaggy phone')).toEqual([])
          expect(listed(shaggy, 'Shaggy tablet')).toHaveLength(1)
          const velma = await pageOf(token)
          expect(listed(velma, 'Shaggy phone')[0]).toContain('(this device)')
          expect(listed(velma, 'Velma phone')).toHaveLength(1)
          expect(listed(await pageOf(c.access_token), 'Shaggy phone')).toHaveLength(1)
        }

        // The new registration is Approved until a refresh completes it.
        await expectMoved(moved.access_token)
        await expectMoved((await refresh(moved)).access_token)
        expect(listed(await pageOf(a.access_token), 'Shaggy tablet')).toHaveLength(1)
      })
    })

    it('drops a deleted registration, and answers 401 to the old token after a reset', async () => {
      const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
      const b = await enrol('client-b', SHAGGY, 'Shaggy tablet')
      await request(server)
        .delete(`${new URL(discovery.registration_endpoint).pathname}/client-a`)
        .set('Authorization', 'Bearer rat-client-a')
        .expect(204)

      const res = await devices({ bearer: b.access_token })
      expect(listed(res, 'Shaggy phone')).toEqual([])
      expect(listed(res, 'Shaggy tablet')).toHaveLength(1)
      expectUnauthorized(await devices({ bearer: a.access_token }))

      await request(server).post('/__fake/reset').expect(204)
      expectUnauthorized(await devices({ bearer: b.access_token }))
    })

    it('still lists a device the Test API suspended, with its status', async () => {
      const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
      const b = await enrol('client-b', SHAGGY, 'Shaggy tablet')
      await request(server)
        .post(`/test/idv/v1/accounts/mobile-app/${b.userCode}/status`)
        .send({ reason: 'REM123' })
        .expect(200)

      const res = await devices({ bearer: a.access_token })
      expect(listed(res, 'Shaggy tablet')[0]).toContain('Suspended')
      expect(listed(res, 'Shaggy phone')[0]).toContain('Activated')
    })

    it('shows the Test API expiry of the caller own app while its token is still valid', async () => {
      const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
      await request(server)
        .post(`/test/idv/v1/accounts/mobile-app/${a.userCode}/expiry`)
        .send({ expiryDate: '2020-01-01T00:00:00Z' })
        .expect(200)

      const row = listed(await devices({ bearer: a.access_token }), 'Shaggy phone')[0]
      expect(row).toContain('Expired')
      expect(row).toContain('2020-01-01')
      expect(row).toContain('(this device)')
    })

    it('shows Expired once the clock passes a Test API expiry that was still ahead', async () => {
      setClock(T0)
      const a = await enrol('client-a', SHAGGY, 'Shaggy phone')
      await request(server)
        .post(`/test/idv/v1/accounts/mobile-app/${a.userCode}/expiry`)
        .send({ expiryDate: '2030-06-15T01:31:00Z' })
        .expect(200)
      expect(listed(await devices({ bearer: a.access_token }), 'Shaggy phone')[0]).toContain('Activated')

      setClock(new Date('2030-06-15T01:31:00Z'))
      const row = listed(await devices({ bearer: a.access_token }), 'Shaggy phone')[0]
      expect(row).toContain('Expired')
      expect(row).toContain('2030-06-15')
    })

    it('labels a missing or blank client_name, and escapes a hostile one', async () => {
      const a = await enrol('client-a', SHAGGY, '<script>alert(1)</script>')
      register('client-b', {})
      await issue('client-b', SHAGGY)
      register('client-c', { client_name: '   ' })
      await issue('client-c', SHAGGY)

      const res = await devices({ bearer: a.access_token })
      expect(rows(res).filter((row) => row.includes('Unnamed device'))).toHaveLength(2)
      expect(res.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
      expect(res.text).not.toContain('<script')
    })
  })

  describe('the account page', () => {
    it('answers 200 HTML with no bearer, with and without the trailing slash', async () => {
      for (const path of [accountPath, `${accountPath}/`]) expectHtml(await get(path), 200)
    })

    it('ignores the bearer and shows no identity data', async () => {
      setClock(T0)
      const { access_token } = await enrol('client-a', SHAGGY, 'Shaggy phone')
      const anonymous = await get(accountPath)
      const pages = [await get(accountPath, { bearer: access_token })]
      setClock(new Date((decodeJwt(access_token).exp as number) * 1000))
      pages.push(await get(accountPath, { bearer: access_token }), await get(accountPath, { bearer: 'unknown' }))

      for (const res of pages) {
        expectHtml(res, 200)
        expect(res.text).toBe(anonymous.text)
      }
      expect(anonymous.text).not.toContain('Shaggy')
    })
  })

  describe('authentication', () => {
    it('answers an HTML 401 with no WWW-Authenticate to a missing, unknown or non-Bearer credential', async () => {
      await enrol('client-a', SHAGGY)

      expectUnauthorized(await devices())
      expectUnauthorized(await devices({ bearer: 'unknown' }))
      expectUnauthorized(await get(devicesPath).set('Authorization', 'Basic dXNlcjpwYXNz'))
    })

    it('answers 200 one millisecond before the access token expires and 401 at the exact instant', async () => {
      setClock(T0)
      const { access_token } = await enrol('client-a', SHAGGY)
      const expiry = (decodeJwt(access_token).exp as number) * 1000

      setClock(new Date(expiry - 1))
      expect((await devices({ bearer: access_token })).status).toBe(200)
      setClock(new Date(expiry))
      expectUnauthorized(await devices({ bearer: access_token }))
    })

    it('answers 401 when the token is still stored but its client is gone', async () => {
      const { access_token } = await enrol('client-a', SHAGGY)
      app.get(ClientStore).delete('client-a')

      expectUnauthorized(await devices({ bearer: access_token }))
    })

    it('recovers server-side: a refresh grant gives a token that lists the same identity', async () => {
      setClock(T0)
      const issued = await enrol('client-a', SHAGGY, 'Shaggy phone')
      await enrol('client-b', SHAGGY, 'Shaggy tablet')
      setClock(new Date((decodeJwt(issued.access_token).exp as number) * 1000))
      expectUnauthorized(await devices({ bearer: issued.access_token }))

      const renewed = await refresh(issued)
      const res = await devices({ bearer: renewed.access_token })
      expect(rows(res)).toHaveLength(2)
      expect(listed(res, 'Shaggy phone')[0]).toContain('(this device)')
    })
  })

  describe('what the pages are', () => {
    const FORBIDDEN = ['BC Services Card', 'gov.bc.ca', '<link', '<img', '<script', '<style', 'href=', 'src=', 'http']

    it('is plainly fake: no BC Gov branding and nothing the WebView would load or run', async () => {
      const { access_token } = await enrol('client-a', SHAGGY)
      const pages = [await devices({ bearer: access_token }), await get(accountPath), await devices()]

      for (const { text } of pages) {
        expect(text).toContain('ias-fake')
        for (const forbidden of FORBIDDEN) expect(text).not.toContain(forbidden)
      }
      expect(pages[1].text).toContain('NOT PRODUCTION')
    })

    it('builds nothing from the request host: an emulator host gets the same bodies', async () => {
      const { access_token } = await enrol('client-a', SHAGGY)
      const host = '10.0.2.2:3000'

      const pairs = [
        [await devices({ bearer: access_token }), await devices({ bearer: access_token, host })],
        [await get(accountPath), await get(accountPath, { host })],
        [await devices(), await devices({ host })],
      ]
      for (const [local, emulator] of pairs) {
        expect(emulator.status).toBe(local.status)
        expect(emulator.text).toBe(local.text)
      }
      expect(pairs.map(([local]) => local.status)).toEqual([200, 200, 401])
    })
  })

  describe('request log and scenarios', () => {
    it('attributes the devices page to the client of the token, and a bearer-less call to no one', async () => {
      const { access_token } = await enrol('client-a', SHAGGY)
      await devices({ bearer: access_token })
      await devices()

      expect((await log({ client_id: 'client-a' })).filter((entry) => entry.route === 'account_devices')).toMatchObject(
        [{ route: 'account_devices', path: '/account/embedded/devices', status: 200 }]
      )
      expect(await log({ unattributed: 'true' })).toEqual([
        expect.objectContaining({ route: 'account_devices', status: 401 }),
      ])
    })

    it('faults one client once, with its own body and without the page headers', async () => {
      const a = await enrol('client-a', SHAGGY)
      const b = await enrol('client-b', VELMA)
      await request(server)
        .put('/__fake/scenarios')
        .send({
          route: 'account_devices',
          client_id: 'client-a',
          fault: { status: 503, body: { message: 'fault' } },
          lifetime: 'once',
        })
        .expect(200)

      expectHtml(await devices({ bearer: b.access_token }), 200)
      const faulted = await devices({ bearer: a.access_token })
      expect(faulted.status).toBe(503)
      expect(faulted.headers['content-type']).toMatch(/^application\/json/)
      expect(faulted.body).toEqual({ message: 'fault' })
      expect(faulted.headers['cache-control']).not.toBe(CACHE)
      expectHtml(await devices({ bearer: a.access_token }), 200)
    })
  })
})
