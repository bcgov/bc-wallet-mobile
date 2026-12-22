import type { KeyObject } from 'node:crypto'
import { createHash, createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { decodeJwt, importJWK, jwtVerify, SignJWT } from 'jose'
import request from 'supertest'

import { CryptoService } from '../src/app/crypto/services/crypto.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { CardType, type Identity, IdentityStore } from '../src/common/store/identity.store.js'
import { decryptJwe } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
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
const DAPHNE = { csn: 'C26444539', birthdate: '1980-09-22' }
// Recorded from the 96x96 JPEG that `sips` decoded; deliberately not computed from PLACEHOLDER_JPEG.
const PLACEHOLDER_SHA256 = 'f28547761751a38f549c42dc5b07451c4c2de2b27d72f5ec9c4c52c9ff5c3d38'
const T0 = new Date('2030-06-15T01:30:00Z')

type Discovery = {
  issuer: string
  jwks_uri: string
  token_endpoint: string
  userinfo_endpoint: string
  device_authorization_endpoint: string
}
type Jwk = Record<string, string>
type TokenBody = { access_token: string; refresh_token: string; id_token: string }
type Claims = Record<string, unknown>
type Entry = { method: string; route: string; path: string; status: number | null; scenario: string | null }
type Person = { csn: string; birthdate: string }

const FULL: Identity = {
  id: 'full',
  cardType: CardType.Combo,
  csn: 'C99000001',
  birthdate: '1990-02-28',
  givenName: 'Norville',
  middleNames: 'Quincy Lee',
  familyName: 'Tester',
  gender: 'F',
  verifiedEmail: 'norville@example.test',
  address: {
    streetAddress: '742 Sample Avenue',
    locality: 'Kelowna',
    region: 'BC',
    postalCode: 'V1Y 0A1',
    country: 'CA',
  },
}

const BARE: Identity = {
  id: 'bare',
  cardType: CardType.NonPhoto,
  csn: 'C99000002',
  birthdate: '1985-07-01',
  givenName: '',
  familyName: ' ',
  address: { streetAddress: '', locality: '', region: '', postalCode: '', country: '' },
}

describe('userinfo (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let jwk: Jwk
  let userinfoPath: string
  let origin: string

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    jwk = ((await request(server).get(new URL(discovery.jwks_uri).pathname)).body as { keys: Jwk[] }).keys[0]
    userinfoPath = new URL(discovery.userinfo_endpoint).pathname
    origin = new URL(discovery.issuer).origin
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
  })

  const register = (clientId: string, overrides: Partial<Jwk> = {}) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [{ ...androidShapedJwk(KEYS[clientId], KIDS[clientId]), ...overrides }] },
      createdAt: new Date('2020-01-02T03:04:05.000Z'),
    })

  // Only Date is replaced, so sockets and supertest keep running on real timers.
  const setClock = (at: string | Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
  }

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
      .post(new URL(discovery.token_endpoint).pathname)
      .type('form')
      .send({
        client_id: clientId,
        client_assertion_type: ASSERTION_TYPE,
        client_assertion: await clientAssertion(clientId),
        ...fields,
      })

  const issue = async (clientId: string, person: Person = SHAGGY): Promise<TokenBody> => {
    const code = (
      await request(server)
        .post(new URL(discovery.device_authorization_endpoint).pathname)
        .type('form')
        .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })
        .expect(200)
    ).body as { device_code: string; user_code: string }
    await request(server)
      .post(`/test/idv/v1/verifications/${code.user_code}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)
    const res = await tokenRequest(clientId, {
      grant_type: DEVICE_CODE_GRANT,
      device_code: code.device_code,
      code: code.user_code,
    })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const refresh = async (clientId: string, refreshToken: string): Promise<TokenBody> => {
    const res = await tokenRequest(clientId, { grant_type: 'refresh_token', refresh_token: refreshToken })
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const get = (path: string, bearer?: string, host?: string) => {
    const req = request(server).get(path).buffer(true)
    if (bearer !== undefined) req.set('Authorization', `Bearer ${bearer}`)
    if (host !== undefined) req.set('Host', host)
    return req
  }

  const userinfo = (bearer?: string, host?: string) => get(userinfoPath, bearer, host)

  const picturePath = (payload: Claims) => new URL(payload.picture as string).pathname

  // Decrypts with the client's key, then verifies the inner RS512 signature against the published JWK.
  // `currentDate` follows a faked clock; jose reads the real one otherwise.
  const claimsOf = async (res: request.Response, clientId = A): Promise<Claims> => {
    expect(res.status).toBe(200)
    const { plaintext } = decryptJwe(res.text, privateKeys[clientId])
    const { payload } = await jwtVerify(plaintext, await importJWK(jwk), {
      algorithms: ['RS512'],
      currentDate: new Date(),
    })
    return payload
  }

  const idTokenClaims = (token: TokenBody) => decodeJwt(decryptJwe(token.id_token, privateKeys[A]).plaintext) as Claims

  // Oldest first; the endpoint answers newest first.
  const log = async (query: string) =>
    ((await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }).requests.reverse()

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

  const expectCurrentDate = (res: request.Response) => {
    const date = res.headers.date
    expect(new Date(date).toUTCString()).toBe(date)
    expect(Math.abs(Date.now() - new Date(date).getTime())).toBeLessThan(5000)
  }

  const expectNoCache = (res: request.Response) => {
    expect(res.headers['cache-control']).toBe('no-cache, no-store, max-age=0, must-revalidate')
    expect(res.headers.pragma).toBe('no-cache')
    expect(res.headers.expires).toBe('0')
  }

  describe('the envelope', () => {
    it('is a JWE around an RS512 JWS, never JSON, encrypted only to the client key', async () => {
      const { access_token } = await issue(A)
      const res = await userinfo(access_token)

      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/^application\/jwt/)
      expect(res.text.split('.')).toHaveLength(5)
      expect(() => {
        JSON.parse(res.text)
      }).toThrow()
      expectCurrentDate(res)
      expectNoCache(res)

      const { header, plaintext } = decryptJwe(res.text, privateKeys[A])
      expect(header).toEqual({ alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT', kid: 'device-key-a' })
      const { payload, protectedHeader } = await jwtVerify(plaintext, await importJWK(jwk), { algorithms: ['RS512'] })
      expect(protectedHeader.alg).toBe('RS512')
      expect(payload.sub).toBe(A)
    })

    it('carries every claim of the app UserInfoResponseData that the fake sends, and the token envelope', async () => {
      app.get(IdentityStore).save(FULL)
      setClock(T0)
      const { access_token } = await issue(A, { csn: FULL.csn!, birthdate: FULL.birthdate })

      expect(await claimsOf(await userinfo(access_token))).toEqual({
        sub: A,
        aud: A,
        iss: discovery.issuer,
        iat: 1907717400,
        jti: expect.any(String) as string,
        family_name: 'Tester',
        given_name: 'Norville',
        given_names: 'Norville Quincy Lee',
        display_name: 'Norville Tester',
        birthdate: 'February 28, 1990',
        gender: 'female',
        address: { formatted: '742 Sample Avenue\nKelowna, BC  V1Y 0A1' },
        email: 'norville@example.test',
        email_verified: true,
        picture: `${origin}/device/picture`,
        card_type: 'BC Services Card Combo',
        card_expiry: 'June 14, 2035',
      })
    })

    it('leaves claims out when the identity has none to give', async () => {
      app.get(IdentityStore).save(BARE)
      const { access_token } = await issue(A, { csn: BARE.csn!, birthdate: BARE.birthdate })

      const claims = await claimsOf(await userinfo(access_token))
      expect(Object.keys(claims).sort()).toEqual([
        'aud',
        'birthdate',
        'card_expiry',
        'card_type',
        'iat',
        'iss',
        'jti',
        'sub',
      ])
      expect(claims).toMatchObject({ card_type: 'BC Services Card Non-Photo', birthdate: 'July 1, 1985' })
    })

    it('omits email, gender and the three claims the app never reads for a seed persona, and keeps its address', async () => {
      const { access_token } = await issue(A)
      const claims = await claimsOf(await userinfo(access_token))
      for (const key of [
        'email',
        'email_verified',
        'gender',
        'identity_assurance_level',
        'credential_reference',
        'transaction_identifier',
      ]) {
        expect(claims).not.toHaveProperty(key)
      }
      expect(claims.address).toEqual({ formatted: '1 Fake Street\nVictoria, BC  V8W 0A0' })
    })
  })

  describe('the picture', () => {
    it('is an absolute URL on the request host, and the bearer fetches a JPEG there', async () => {
      const { access_token } = await issue(A)
      const claims = await claimsOf(await userinfo(access_token, '10.0.2.2:3000'))
      expect(claims.picture).toBe('http://10.0.2.2:3000/device/picture')
      expect(claims.iss).toBe('http://10.0.2.2:3000/device/')

      const res = await get(picturePath(claims), access_token)
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('image/jpeg')
      const bytes = res.body as Buffer
      expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
      expect([...bytes.subarray(-2)]).toEqual([0xff, 0xd9])
      expect(Number(res.headers['content-length'])).toBe(bytes.length)
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(PLACEHOLDER_SHA256)
      expectCurrentDate(res)
      expectNoCache(res)
    })

    it('has no picture claim for a non-photo card, whose token still gets the image', async () => {
      const { access_token } = await issue(A, DAPHNE)
      expect(await claimsOf(await userinfo(access_token))).not.toHaveProperty('picture')
      const res = await get('/device/picture', access_token)
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('image/jpeg')
    })
  })

  describe('rejected bearers', () => {
    const both = (bearer?: string) => [userinfo(bearer), get('/device/picture', bearer)]

    it('answers invalid_token for a value that is not a token, and for a refresh token', async () => {
      const issued = await issue(A)
      for (const bearer of ['not-a-jwt', issued.refresh_token]) {
        for (const pending of both(bearer)) {
          expectBearerError(await pending, 'invalid_token', 'Invalid access token')
        }
      }
    })

    it('answers invalid_token for a well-formed token the fake did not issue, naming a client with real tokens', async () => {
      const issued = await issue(A)
      expect((await userinfo(issued.access_token)).status).toBe(200)

      const now = Math.floor(Date.now() / 1000)
      const forged = await app
        .get(CryptoService)
        .sign({ azp: A, sub: A, iss: discovery.issuer, iat: now, exp: now + 3600, jti: randomUUID() })
      for (const pending of both(forged)) expectBearerError(await pending, 'invalid_token', 'Invalid access token')
      const attributed = await log(`?client_id=${A}`)
      expect(attributed.filter((entry) => entry.status === 401)).toHaveLength(2)
    })

    it('answers unauthorized without a bearer', async () => {
      for (const pending of both()) {
        const res = await pending
        const { error_description: description } = res.body as { error_description?: unknown }
        expect(typeof description === 'string' && description.trim().length > 0).toBe(true)
        expectBearerError(res, 'unauthorized', description as string)
      }
    })

    it('logs a bearer that names no client as unattributed, so the rejection is not a guard', async () => {
      await userinfo('not-a-jwt')
      expect(await log('?unattributed=true')).toEqual([
        expect.objectContaining({ route: 'userinfo', path: '/device/userinfo', status: 401 }),
      ])
    })
  })

  describe('expiry and refresh', () => {
    it('dies at its own exp, and a refresh gives a new token for the same person', async () => {
      setClock(T0)
      const issued = await issue(A)
      const old = issued.access_token
      const alive = await claimsOf(await userinfo(old))

      setClock(new Date(T0.getTime() + 3599_000))
      expect((await userinfo(old)).status).toBe(200)
      expect((await get(picturePath(alive), old)).status).toBe(200)

      setClock(new Date(T0.getTime() + 3600_000))
      expectBearerError(await userinfo(old), 'invalid_token', 'Invalid access token')
      expectBearerError(await get(picturePath(alive), old), 'invalid_token', 'Invalid access token')
      const entries = await log(`?client_id=${A}`)
      expect(entries.slice(-2).map((entry) => [entry.route, entry.status])).toEqual([
        ['userinfo', 401],
        ['userinfo_picture', 401],
      ])

      const renewed = await refresh(A, issued.refresh_token)
      const after = await claimsOf(await userinfo(renewed.access_token))
      expect(after).toMatchObject({ family_name: 'Rogers', given_name: 'Shaggy', card_expiry: alive.card_expiry })
      expect((await userinfo(old)).status).toBe(401)
    })

    it('keeps one client two persons apart, each with its own grant expiry', async () => {
      setClock('2030-06-15T23:45:00Z')
      const shaggy = await issue(A, SHAGGY)
      setClock('2030-06-16T00:15:00Z')
      const velma = await issue(A, VELMA)

      setClock('2030-06-16T00:20:00Z')
      const shaggyClaims = await claimsOf(await userinfo(shaggy.access_token))
      expect(shaggyClaims).toMatchObject({
        given_name: 'Shaggy',
        family_name: 'Rogers',
        birthdate: 'November 14, 1998',
        card_type: 'BC Services Card Photo',
        card_expiry: 'June 14, 2035',
      })
      expect(await claimsOf(await userinfo(velma.access_token))).toMatchObject({
        given_name: 'Velma',
        family_name: 'Dinkley',
        birthdate: 'December 17, 1995',
        card_type: 'BC Services Card Combo',
        card_expiry: 'June 15, 2035',
      })

      const renewed = await refresh(A, shaggy.refresh_token)
      expect(await claimsOf(await userinfo(renewed.access_token))).toMatchObject({
        given_name: 'Shaggy',
        card_expiry: 'June 14, 2035',
      })
      expect(await claimsOf(await userinfo(velma.access_token))).toMatchObject({
        given_name: 'Velma',
        card_expiry: 'June 15, 2035',
      })
      expect(await claimsOf(await userinfo(shaggy.access_token))).toMatchObject({ given_name: 'Shaggy' })

      for (const [token, userinfoRes] of [
        [shaggy, shaggyClaims],
        [velma, await claimsOf(await userinfo(velma.access_token))],
        [renewed, await claimsOf(await userinfo(renewed.access_token))],
      ] as const) {
        expect(idTokenClaims(token)).toMatchObject({
          family_name: userinfoRes.family_name,
          given_name: userinfoRes.given_name,
          bcsc_card_type: userinfoRes.card_type,
        })
      }
      expect(decodeJwt(shaggy.refresh_token).exp).toBe(2065477500)
      expect(decodeJwt(velma.refresh_token).exp).toBe(2065479300)
    })
  })

  describe('a key the userinfo cannot be encrypted to', () => {
    it('answers 500 server_error, logs it, and recovers once the key is back', async () => {
      const { access_token } = await issue(A)
      register(A, { n: '' })

      const res = await userinfo(access_token)
      expect(res.status).toBe(500)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(res.body).toEqual({ error: 'server_error', error_description: 'server_error' })
      expect((await log(`?client_id=${A}`)).at(-1)).toMatchObject({ route: 'userinfo', status: 500 })
      expect((await get('/device/picture', access_token)).status).toBe(200)

      register(A)
      expect(await claimsOf(await userinfo(access_token))).toMatchObject({ given_name: 'Shaggy' })
      expect((await get('/device/picture', access_token)).status).toBe(200)
    })
  })

  describe('request log and scenarios', () => {
    it('attributes both routes to the client of the token', async () => {
      const { access_token } = await issue(A)
      await userinfo(access_token)
      await get('/device/picture', access_token)

      const own = (await log(`?client_id=${A}`)).filter((entry) => entry.route.startsWith('userinfo'))
      expect(own).toMatchObject([
        { method: 'GET', route: 'userinfo', path: '/device/userinfo', status: 200, scenario: null },
        { method: 'GET', route: 'userinfo_picture', path: '/device/picture', status: 200, scenario: null },
      ])
      expect((await log(`?client_id=${B}`)).filter((entry) => entry.route.startsWith('userinfo'))).toEqual([])
    })

    it('faults userinfo once and then answers, and takes a fault on the picture route', async () => {
      const { access_token } = await issue(A)
      const put = (route: string) =>
        request(server)
          .put('/__fake/scenarios')
          .send({ route, client_id: A, fault: { status: 401 }, lifetime: 'once' })
          .expect(200)

      await put('userinfo')
      expect((await userinfo(access_token)).status).toBe(401)
      expect((await log(`?client_id=${A}`)).at(-1)?.scenario).not.toBeNull()
      expect((await userinfo(access_token)).status).toBe(200)

      await put('userinfo_picture')
      expect((await get('/device/picture', access_token)).status).toBe(401)
      expect((await get('/device/picture', access_token)).status).toBe(200)
    })
  })

  describe('isolation and reset', () => {
    it('gives each client its own person, and resets one client without touching the other', async () => {
      const a = await issue(A, SHAGGY)
      const b = await issue(B, VELMA)
      const resA = await userinfo(a.access_token)
      const resB = await userinfo(b.access_token)
      expect(await claimsOf(resA, A)).toMatchObject({ sub: A, given_name: 'Shaggy' })
      expect(await claimsOf(resB, B)).toMatchObject({ sub: B, given_name: 'Velma' })

      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)
      for (const path of [userinfoPath, '/device/picture']) {
        expectBearerError(await get(path, a.access_token), 'invalid_token', 'Invalid access token')
        expect((await get(path, b.access_token)).status).toBe(200)
      }

      await request(server).post('/__fake/reset').expect(204)
      expectBearerError(await userinfo(b.access_token), 'invalid_token', 'Invalid access token')
    })

    it('keeps userinfo at 200 when a decline is decided after the tokens were issued', async () => {
      const code = (
        await request(server)
          .post(new URL(discovery.device_authorization_endpoint).pathname)
          .type('form')
          .send({ client_id: A, card_serial_number: SHAGGY.csn, birth_date: SHAGGY.birthdate })
      ).body as { device_code: string; user_code: string }
      const decide = (decision: string) =>
        request(server)
          .post(`/test/idv/v1/verifications/${code.user_code}/decision`)
          .send({ channel: 'COUNTER', decision, userMessage: 'Not today', internalComment: 'Declined by test' })
      expect((await decide('APPROVE')).body).toEqual({ status: 'VERIFIED' })
      const res = await tokenRequest(A, {
        grant_type: DEVICE_CODE_GRANT,
        device_code: code.device_code,
        code: code.user_code,
      })
      const { access_token } = res.body as TokenBody

      expect((await decide('DECLINE')).body).toEqual({ status: 'DECLINED' })
      expect((await userinfo(access_token)).status).toBe(200)
    })
  })
})
