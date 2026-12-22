import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { decodeJwt, importJWK, jwtVerify, UnsecuredJWT } from 'jose'
import request from 'supertest'

import { rogueJwksKey, rogueSignerKey } from '../src/app/crypto/keys/rogue-keys.js'
import { CryptoService } from '../src/app/crypto/services/crypto.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { decryptJwe, JweDecryptError, JweTagMismatchError } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

type JwksBody = { keys: { kty: string; e: string; kid: string; alg: string; n: string }[] }

describe('crypto (e2e)', () => {
  let app: NestExpressApplication

  beforeAll(async () => {
    app = await createTestApp()
  })

  afterAll(async () => {
    await app.close()
  })

  const fetchJwks = async () => {
    const res = await request(app.getHttpServer()).get('/device/jwk')
    return { res, body: res.body as JwksBody }
  }

  it('serves the JWKS at GET /device/jwk', async () => {
    const { res, body } = await fetchJwks()

    expect(res.status).toBe(200)
    expect(res.type).toBe('application/json')
    expect(body.keys[0]?.kid).toBe('ias-fake-signing-1')
  })

  it('serves the same JWKS at the jwks_uri the discovery document advertises', async () => {
    const discovery = await request(app.getHttpServer())
      .get('/device/.well-known/openid-configuration')
      .set('Host', '10.0.2.2:3000')
    const { jwks_uri: jwksUri } = discovery.body as { jwks_uri: string }

    const res = await request(app.getHttpServer()).get(new URL(jwksUri).pathname)

    expect(res.status).toBe(200)
    expect(res.body).toEqual((await fetchJwks()).body)
  })

  it('signs tokens that verify against the key it publishes over HTTP', async () => {
    const jws = await app.get(CryptoService).sign({ sub: 'user' })
    const { body } = await fetchJwks()
    const key = body.keys[0]
    expect(Object.keys(key ?? {}).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n'])
    expect(key?.alg).toBe('RS512')

    const verified = await jwtVerify(jws, await importJWK(key ?? {}), { algorithms: ['RS512'] })

    expect(verified.payload).toEqual({ sub: 'user' })
  })
})

type Claims = Record<string, unknown>
type TokenBody = { access_token: string; id_token: string; refresh_token: string; expires_in: number }
type RegistrationBody = {
  client_id: string
  registration_access_token: string
  jwks: { keys: Record<string, string>[] }
}

const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const A = 'crypto-client-a'
const B = 'crypto-client-b'
const KEYS: Record<string, typeof DEVICE_KEY_A> = { [A]: DEVICE_KEY_A, [B]: DEVICE_KEY_B }
const PRIVATE = {
  [A]: createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' }),
  [B]: createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' }),
}
const A_KID = 'device-key-a'
const PAST = 1_000_000_000

describe('crypto faults (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let publicKey: Awaited<ReturnType<typeof importJWK>>

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    const { keys } = (await request(server).get('/device/jwk')).body as JwksBody
    publicKey = await importJWK(keys[0] ?? {})
  })

  afterAll(async () => {
    await app.close()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    for (const clientId of [A, B]) {
      app.get(ClientStore).save({
        clientId,
        registrationAccessToken: `rat-${clientId}`,
        metadata: {},
        jwks: { keys: [androidShapedJwk(KEYS[clientId], clientId === A ? A_KID : 'device-key-b')] },
        createdAt: new Date(),
      })
    }
  })

  const setFault = (
    route: string,
    target: { client_id: string } | { global: true },
    fault: unknown,
    lifetime: unknown = 'once'
  ) =>
    request(server)
      .put('/__fake/scenarios')
      .send({ route, ...target, fault, lifetime })
      .expect(200)

  const newCode = async (clientId: string) => {
    const res = await request(server)
      .post('/device/devicecode')
      .type('form')
      .send({ client_id: clientId, card_serial_number: 'C42606379', birth_date: '1998-11-14' })
      .expect(200)
    return (res.body as { device_code: string }).device_code
  }

  const approve = (deviceCode: string) => {
    const store = app.get(DeviceCodeStore)
    const record = store.get(deviceCode)
    if (record) store.save({ ...record, status: DeviceCodeStatus.Approved })
  }

  const clientAssertion = (clientId: string) => new UnsecuredJWT({}).setIssuer(clientId).setSubject(clientId).encode()

  const exchange = (clientId: string, deviceCode: string) =>
    request(server)
      .post('/device/token')
      .type('form')
      .send({
        grant_type: DEVICE_CODE_GRANT,
        device_code: deviceCode,
        client_id: clientId,
        client_assertion: clientAssertion(clientId),
      })

  const refresh = (clientId: string, refreshToken: string) =>
    request(server)
      .post('/device/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_assertion: clientAssertion(clientId),
        refresh_token: refreshToken,
      })

  const tokensFor = async (clientId: string): Promise<TokenBody> => {
    const code = await newCode(clientId)
    approve(code)
    const res = await exchange(clientId, code)
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const userinfo = (accessToken: string) =>
    request(server).get('/device/userinfo').set('Authorization', `Bearer ${accessToken}`)

  const verified = async (jws: string) =>
    (await jwtVerify(jws, publicKey, { algorithms: ['RS512'], currentDate: new Date(0) })).payload

  const idClaims = async (jwe: string, clientId: string): Promise<Claims> =>
    verified(decryptJwe(jwe, PRIVATE[clientId as typeof A]).plaintext)

  const lifetimeOf = ({ iat, exp }: { iat?: unknown; exp?: unknown }): number => {
    if (typeof iat !== 'number' || typeof exp !== 'number') throw new Error('expected numeric iat and exp claims')
    return exp - iat
  }

  describe('jwks_other_key', () => {
    it('leads the JWKS with another key for one call, then serves the published key alone', async () => {
      await setFault('jwks', { global: true }, { kind: 'jwks_other_key' })

      const faulted = (await request(server).get('/device/jwk')).body as JwksBody
      const clean = (await request(server).get('/device/jwk')).body as JwksBody

      expect(faulted.keys.map((key) => key.kid)).toEqual(['ias-fake-rogue-jwks', 'ias-fake-signing-1'])
      expect(Object.keys(faulted.keys[0] ?? {}).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n'])
      expect(clean.keys.map((key) => key.kid)).toEqual(['ias-fake-signing-1'])
    })
  })

  describe('jwe_wrong_key', () => {
    it('encrypts for one client to a key it never held while another client stays valid', async () => {
      const [tokensA, tokensB] = [await tokensFor(A), await tokensFor(B)]
      await setFault('token', { client_id: A }, { kind: 'jwe_wrong_key' }, 'sticky')
      await setFault('userinfo', { client_id: A }, { kind: 'jwe_wrong_key' }, 'sticky')
      const codeA = await newCode(A)
      approve(codeA)
      const codeB = await newCode(B)
      approve(codeB)

      const [exchangeA, exchangeB, infoA, infoB] = await Promise.all([
        exchange(A, codeA),
        exchange(B, codeB),
        userinfo(tokensA.access_token),
        userinfo(tokensB.access_token),
      ])

      const faultedId = (exchangeA.body as TokenBody).id_token
      expect(() => decryptJwe(faultedId, PRIVATE[A])).toThrow(JweDecryptError)
      expect(decryptJwe(faultedId, rogueJwksKey().privateKey).header.kid).toBe(A_KID)
      expect(infoA.status).toBe(200)
      expect(infoA.headers['content-type']).toMatch(/^application\/jwt/)
      expect(() => decryptJwe(infoA.text, PRIVATE[A])).toThrow(JweDecryptError)
      const opened = decryptJwe(infoA.text, rogueJwksKey().privateKey)
      expect(opened.header.kid).toBe(A_KID)
      expect(await verified(opened.plaintext)).toMatchObject({ aud: A, sub: A })
      expect(await idClaims((exchangeB.body as TokenBody).id_token, B)).toMatchObject({ aud: B })
      expect(await idClaims(infoB.text, B)).toMatchObject({ aud: B })
    })
  })

  describe('a crypto fault on a pending grant', () => {
    it('is consumed by the authorization_pending answer, and the retry is clean', async () => {
      const code = await newCode(A)
      await setFault('token', { client_id: A }, { kind: 'jwe_bad_tag' })

      const pending = await exchange(A, code)
      expect(pending.status).toBe(400)
      expect((pending.body as { error: string }).error).toBe('authorization_pending')

      approve(code)
      const retry = await exchange(A, code)
      expect(retry.status).toBe(200)
      expect(await idClaims((retry.body as TokenBody).id_token, A)).toMatchObject({ aud: A })
    })

    it('breaks the tag of the id_token once the grant is approved', async () => {
      const code = await newCode(A)
      approve(code)
      await setFault('token', { client_id: A }, { kind: 'jwe_bad_tag' })

      const res = await exchange(A, code)

      expect(res.status).toBe(200)
      expect(() => decryptJwe((res.body as TokenBody).id_token, PRIVATE[A])).toThrow(JweTagMismatchError)
    })
  })

  describe('claims on a token exchange', () => {
    it('changes the id_token and leaves the access token alone (target encrypted)', async () => {
      const code = await newCode(A)
      approve(code)
      await setFault('token', { client_id: A }, { kind: 'claims', set: { exp: PAST } })

      const res = await exchange(A, code)
      const body = res.body as TokenBody

      expect((await idClaims(body.id_token, A)).exp).toBe(PAST)
      expect(decodeJwt(body.access_token).exp).toBeGreaterThan(Date.now() / 1000)
    })

    it('changes the access token and leaves the id_token alone (target signed)', async () => {
      const code = await newCode(A)
      approve(code)
      await setFault('token', { client_id: A }, { kind: 'claims', target: 'signed', set: { exp: PAST } })

      const body = (await exchange(A, code)).body as TokenBody

      expect(decodeJwt(body.access_token).exp).toBe(PAST)
      expect(decodeJwt(body.refresh_token).exp).toBeGreaterThan(Date.now() / 1000)
      const id = decryptJwe(body.id_token, PRIVATE[A]).plaintext
      expect(decodeJwt(id).exp).toBeGreaterThan(Date.now() / 1000)
      expect((await userinfo(body.access_token)).status).toBe(200)
    })
  })

  describe('claims on the final id_token claim set', () => {
    it('changes and removes the bcsc_* claims derived from the account', async () => {
      const plain = await idClaims((await tokensFor(A)).id_token, A)
      expect(plain).toMatchObject({ bcsc_event: 'Authorization', bcsc_reason: 'Approved by Agent' })
      expect(plain).toHaveProperty('bcsc_status_date')
      expect(plain).toHaveProperty('bcsc_devices_count')
      const code = await newCode(A)
      approve(code)
      await setFault(
        'token',
        { client_id: A },
        {
          kind: 'claims',
          set: { bcsc_event: 'Expire', bcsc_devices_count: 0 },
          remove: ['bcsc_reason', 'bcsc_status_date'],
        }
      )

      const faulted = await idClaims(((await exchange(A, code)).body as TokenBody).id_token, A)

      expect(faulted).toMatchObject({ bcsc_event: 'Expire', bcsc_devices_count: 0, aud: A })
      expect(faulted).not.toHaveProperty('bcsc_reason')
      expect(faulted).not.toHaveProperty('bcsc_status_date')
      expect(faulted).toHaveProperty('bcsc_max_devices')
    })
  })

  describe('claims on userinfo', () => {
    it('carries the changed claim once, and the next response does not', async () => {
      const { access_token: accessToken } = await tokensFor(A)
      await setFault('userinfo', { client_id: A }, { kind: 'claims', set: { aud: 'someone-else' }, remove: ['iss'] })

      const faulted = await idClaims((await userinfo(accessToken)).text, A)
      const next = await idClaims((await userinfo(accessToken)).text, A)

      expect(faulted.aud).toBe('someone-else')
      expect(faulted).not.toHaveProperty('iss')
      expect(next.aud).toBe(A)
      expect(next).toHaveProperty('iss')
    })
  })

  describe('exp_in', () => {
    // The app's isTokenExpired (utils/token-expiry.ts): jwt-decode there, jose's decodeJwt here.
    const APP_BUFFER_MS = 30_000
    const appTreatsExpired = (jws: string, nowMs: number) => nowMs >= (decodeJwt(jws).exp ?? 0) * 1000 - APP_BUFFER_MS

    // beforeEach saved the clients with a real-clock createdAt, so the fake clock must not start before it.
    let t0Ms = 0
    const at = (seconds: number) => vi.setSystemTime(t0Ms + seconds * 1000)
    const startClock = () => {
      t0Ms = Math.ceil(Date.now() / 1000) * 1000
      vi.useFakeTimers({ toFake: ['Date'] })
      at(0)
    }

    const accessLifetime = (body: TokenBody) => lifetimeOf(decodeJwt(body.access_token))
    const idLifetime = async (body: TokenBody, clientId: string) => lifetimeOf(await idClaims(body.id_token, clientId))

    const expIn = (extra: Record<string, unknown> = {}) => ({ kind: 'claims', exp_in: 120, ...extra })

    it('gives the access token a life of exp_in on target signed, and leaves the id_token and expires_in alone', async () => {
      startClock()
      const clean = await tokensFor(B)
      await setFault('token', { client_id: A }, expIn({ target: 'signed' }))

      const faulted = await tokensFor(A)

      expect(accessLifetime(faulted)).toBe(120)
      expect(accessLifetime(clean)).not.toBe(120)
      expect(await idLifetime(faulted, A)).toBe(await idLifetime(clean, B))
      expect(faulted.expires_in).toBe(clean.expires_in)
    })

    it("keeps accepting the original bearer past the rewritten exp, until the fake's own deadline", async () => {
      startClock()
      const clean = await tokensFor(B)
      await setFault('token', { client_id: A }, expIn({ target: 'signed' }))
      const faulted = await tokensFor(A)
      const { iat } = decodeJwt(faulted.access_token)
      // The fake's deadline: the record's expiresAt, set at issuance from iat and expires_in (token.service.ts:159).
      const deadlineMs = (iat ?? 0) * 1000 + faulted.expires_in * 1000

      at(121)
      expect(decodeJwt(faulted.access_token).exp).toBeLessThan(t0Ms / 1000 + 121)
      expect(121).toBeLessThan(clean.expires_in)
      expect((await userinfo(faulted.access_token)).status).toBe(200)

      // The check is `expiresAt <= now` (userinfo.service.ts:69): the last valid instant is 1 ms before.
      vi.setSystemTime(deadlineMs - 1)
      expect((await userinfo(faulted.access_token)).status).toBe(200)
      vi.setSystemTime(deadlineMs)
      const expired = await userinfo(faulted.access_token)
      expect(expired.status).toBe(401)
      expect(expired.body).toEqual({ error: 'invalid_token', error_description: 'Invalid access token' })
    })

    it('gives the id_token a life of exp_in on target encrypted, and leaves the access token alone', async () => {
      startClock()
      const clean = await tokensFor(B)
      await setFault('token', { client_id: A }, expIn({ target: 'encrypted' }))

      const faulted = await tokensFor(A)

      expect(await idLifetime(faulted, A)).toBe(120)
      expect(accessLifetime(faulted)).toBe(accessLifetime(clean))
    })

    it('gives each token of a sticky fault its own exp', async () => {
      startClock()
      await setFault('token', { client_id: A }, expIn({ target: 'signed' }), 'sticky')
      const first = await tokensFor(A)

      at(300)
      const second = (await refresh(A, first.refresh_token).expect(200)).body as TokenBody

      expect(accessLifetime(first)).toBe(120)
      expect(accessLifetime(second)).toBe(120)
      expect(decodeJwt(second.access_token).exp).toBe((decodeJwt(first.access_token).exp ?? 0) + 300)
    })

    it('shortens one token under a once fault, and the refreshed token has the usual life', async () => {
      startClock()
      const clean = await tokensFor(B)
      await setFault('token', { client_id: A }, expIn({ target: 'signed' }))
      const first = await tokensFor(A)

      const second = (await refresh(A, first.refresh_token).expect(200)).body as TokenBody

      expect(accessLifetime(first)).toBe(120)
      expect(accessLifetime(second)).toBe(accessLifetime(clean))
    })

    describe("against the app's 30 s refresh buffer", () => {
      const stickyTokens = async (expInSeconds: number): Promise<TokenBody[]> => {
        startClock()
        await setFault('token', { client_id: A }, expIn({ target: 'signed', exp_in: expInSeconds }), 'sticky')
        const tokens = [await tokensFor(A)]
        for (const seconds of [300, 600]) {
          at(seconds)
          const previous = tokens.at(-1) as TokenBody
          tokens.push((await refresh(A, previous.refresh_token).expect(200)).body as TokenBody)
        }
        return tokens
      }
      const issuedAtMs = (body: TokenBody) => (decodeJwt(body.access_token).iat ?? 0) * 1000

      it('expires each token of a sticky exp_in of 120 for the app 90 s after its own issuance', async () => {
        const tokens = await stickyTokens(120)

        expect(tokens).toHaveLength(3)
        for (const body of tokens) {
          expect(appTreatsExpired(body.access_token, issuedAtMs(body) + 89_999)).toBe(false)
          expect(appTreatsExpired(body.access_token, issuedAtMs(body) + 90_000)).toBe(true)
        }
      })

      it.each([1, 29, 30])('expires each token of a sticky exp_in of %s on arrival', async (expInSeconds) => {
        const tokens = await stickyTokens(expInSeconds)

        expect(tokens).toHaveLength(3)
        for (const body of tokens) {
          expect(accessLifetime(body)).toBe(expInSeconds)
          expect(appTreatsExpired(body.access_token, issuedAtMs(body))).toBe(true)
        }
      })

      it('is expired on arrival at 30 s, and one second later at 31 s', async () => {
        startClock()
        await setFault('token', { client_id: A }, expIn({ target: 'signed', exp_in: 30 }))
        const thirty = (await tokensFor(A)).access_token
        await setFault('token', { client_id: A }, expIn({ target: 'signed', exp_in: 31 }))
        const thirtyOne = (await tokensFor(A)).access_token
        const issuedMs = (decodeJwt(thirty).iat ?? 0) * 1000

        expect(appTreatsExpired(thirty, issuedMs)).toBe(true)
        expect(appTreatsExpired(thirtyOne, issuedMs)).toBe(false)
        expect(appTreatsExpired(thirtyOne, issuedMs + 1000)).toBe(true)
      })
    })

    it('adds an exp to userinfo, which carries none', async () => {
      const { access_token: accessToken } = await tokensFor(A)
      await setFault('userinfo', { client_id: A }, expIn())

      const claims = await idClaims((await userinfo(accessToken)).text, A)

      expect(lifetimeOf(claims)).toBe(120)
    })

    it('is refused with a 400 next to exp in set', async () => {
      const res = await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'token', client_id: A, fault: expIn({ target: 'signed', set: { exp: 1 } }), lifetime: 'once' })

      expect(res.status).toBe(400)
      expect(res.body).toEqual({
        error: 'invalid_request',
        error_description: 'claims cannot combine exp_in with exp in set',
      })
    })

    it('is refused with a 400 next to an iat in set that is not a number', async () => {
      const res = await request(server)
        .put('/__fake/scenarios')
        .send({
          route: 'token',
          client_id: A,
          fault: expIn({ target: 'signed', set: { iat: 'soon' } }),
          lifetime: 'once',
        })

      expect(res.status).toBe(400)
      expect(res.body).toEqual({
        error: 'invalid_request',
        error_description: `claims with exp_in needs iat in set to be an integer from 0 to ${Number.MAX_SAFE_INTEGER - 120}`,
      })
    })
  })

  describe('on registration', () => {
    const body = (key: Record<string, string>) => ({ client_name: 'Pixel 9', jwks: { keys: [key] } })
    const key = androidShapedJwk(DEVICE_KEY_A, 'reg-kid')
    const register = () => request(server).post('/device/register').send(body(key))

    it('rewrites iss and drops iat on the registration access token, keeping its jti and aud, and the token still works', async () => {
      await setFault(
        'register',
        { global: true },
        { kind: 'claims', target: 'signed', set: { iss: 'https://elsewhere.example/' }, remove: ['iat'] }
      )

      const res = await register()
      const registered = res.body as RegistrationBody
      const claims = decodeJwt(registered.registration_access_token)

      expect(res.status).toBe(201)
      expect(claims.iss).toBe('https://elsewhere.example/')
      expect(claims).not.toHaveProperty('iat')
      expect(claims.aud).toBe(registered.client_id)
      expect(claims.jti).toEqual(expect.any(String))
      await request(server)
        .get(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${registered.registration_access_token}`)
        .expect(200)
    })

    it('gives the registration access token a life of exp_in on register, and the token still works', async () => {
      await setFault('register', { global: true }, { kind: 'claims', target: 'signed', exp_in: 120 })

      const registered = (await register().expect(201)).body as RegistrationBody

      const claims = decodeJwt(registered.registration_access_token)
      expect(lifetimeOf(claims)).toBe(120)
      await request(server)
        .get(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${registered.registration_access_token}`)
        .expect(200)
    })

    it('gives the rotated registration access token a life of exp_in on register_update, and the token still works', async () => {
      const registered = (await register()).body as RegistrationBody
      await setFault(
        'register_update',
        { client_id: registered.client_id },
        { kind: 'claims', target: 'signed', exp_in: 120 }
      )

      const updated = await request(server)
        .put(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${registered.registration_access_token}`)
        .send(body(androidShapedJwk(DEVICE_KEY_B, 'reg-kid-2')))
        .expect(200)

      const rotated = (updated.body as RegistrationBody).registration_access_token
      const claims = decodeJwt(rotated)
      expect(lifetimeOf(claims)).toBe(120)
      await request(server)
        .get(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${rotated}`)
        .expect(200)
    })

    it('refuses to rewrite the aud of a registration access token, because later calls are attributed from it', async () => {
      const res = await request(server)
        .put('/__fake/scenarios')
        .send({
          route: 'register',
          global: true,
          fault: { kind: 'claims', target: 'signed', set: { aud: 'another-client' } },
          lifetime: 'once',
        })

      expect(res.status).toBe(400)
    })

    it('echoes another modulus on a registration, and a later read echoes the real key', async () => {
      await setFault('register', { global: true }, { kind: 'registration_other_modulus' })

      const registered = (await register()).body as RegistrationBody
      const read = (
        await request(server)
          .get(`/device/register/${registered.client_id}`)
          .set('Authorization', `Bearer ${registered.registration_access_token}`)
      ).body as RegistrationBody

      expect(registered.jwks.keys[0]?.n).not.toBe(key.n)
      expect(registered.jwks.keys[0]?.n).toBe(rogueJwksKey().publicKey.export({ format: 'jwk' }).n)
      expect(registered.jwks.keys[0]?.n).not.toBe(rogueSignerKey().publicKey.export({ format: 'jwk' }).n)
      expect(registered.jwks.keys[0]?.kid).toBe('reg-kid')
      expect(read.jwks.keys[0]?.n).toBe(key.n)
    })

    it('still stores the keys and rotates the token when an update echoes another modulus', async () => {
      const registered = (await register()).body as RegistrationBody
      const second = androidShapedJwk(DEVICE_KEY_B, 'reg-kid-2')
      await setFault('register_update', { client_id: registered.client_id }, { kind: 'registration_other_modulus' })

      const updated = await request(server)
        .put(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${registered.registration_access_token}`)
        .send(body(second))
      const echoed = updated.body as RegistrationBody

      expect(updated.status).toBe(200)
      expect(echoed.jwks.keys.map((echoedKey) => echoedKey.kid)).toEqual(['reg-kid-2', 'reg-kid'])
      const rogueN = rogueJwksKey().publicKey.export({ format: 'jwk' }).n
      expect(echoed.jwks.keys.map((echoedKey) => echoedKey.n)).toEqual([rogueN, rogueN])
      expect(echoed.registration_access_token).not.toBe(registered.registration_access_token)
      const read = await request(server)
        .get(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${echoed.registration_access_token}`)
      expect((read.body as RegistrationBody).jwks.keys[0]?.n).toBe(second.n)
      await request(server)
        .get(`/device/register/${registered.client_id}`)
        .set('Authorization', `Bearer ${registered.registration_access_token}`)
        .expect(401)
    })
  })
})
