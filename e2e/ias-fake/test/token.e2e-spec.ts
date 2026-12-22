import type { KeyObject } from 'node:crypto'
import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify, SignJWT } from 'jose'
import request from 'supertest'

import { CryptoService } from '../src/app/crypto/services/crypto.service.js'
import {
  ClientRegistration,
  ClientStore,
  type MobileAppState,
  MobileAppStatus,
} from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { CardType, IdentityStore } from '../src/common/store/identity.store.js'
import { TokenStore } from '../src/common/store/token.store.js'
import { decryptJwe } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const SCOPE = 'openid profile email address offline_access'
// The app's TokenResponse (useTokens.tsx).
const SIX_FIELDS = ['access_token', 'expires_in', 'id_token', 'refresh_token', 'scope', 'token_type']
const CREATED_AT = new Date('2020-01-02T03:04:05.000Z')
const A = 'client-a'
const B = 'client-b'
const KIDS: Record<string, string> = { [A]: 'device-key-a', [B]: 'device-key-b' }
const privateKeys: Record<string, KeyObject> = {
  [A]: createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' }),
  [B]: createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' }),
}

const FIVE_YEARS_SECONDS = 157_680_000
// The app treats a token as expired this long before its `exp` (token-expiry.ts).
const APP_EXPIRY_BUFFER_MS = 30_000
const LIFETIME_PATH = '/__fake/token-lifetime'

const SHAGGY = { csn: 'C42606379', birthDate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthDate: '1995-12-17' }

// Fixed clock for tests that store a grant ending a year later, so the grant is live whenever the suite runs.
const PINNED_NOW = new Date('2031-03-04T05:06:07.000Z')
const GRANT_END = new Date('2032-03-04T05:06:07.000Z')

type Discovery = {
  issuer: string
  jwks_uri: string
  token_endpoint: string
  device_authorization_endpoint: string
  account_devices_endpoint: string
}
type Jwk = Record<string, string>
type TokenBody = {
  access_token: string
  token_type: string
  refresh_token: string
  expires_in: number
  scope: string
  id_token: string
}
type ErrorBody = { error: string; error_description: string }
type Entry = { method: string; route: string; path: string; status: number | null; scenario: string | null }
type Claims = Record<string, unknown>

// The native code builds the body by hand, unencoded and in this order.
const form = (pairs: [string, string][]) => pairs.map(([key, value]) => `${key}=${value}`).join('&')

describe('token (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let jwk: Jwk

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    jwk = ((await request(server).get(new URL(discovery.jwks_uri).pathname)).body as { keys: Jwk[] }).keys[0]
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    register(A, DEVICE_KEY_A)
    register(B, DEVICE_KEY_B)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const register = (clientId: string, key: typeof DEVICE_KEY_A, overrides: Partial<Jwk> = {}) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [{ ...androidShapedJwk(key, KIDS[clientId] ?? 'kid'), ...overrides }] },
      createdAt: CREATED_AT,
    })

  const newCode = async (clientId: string, persona = SHAGGY) => {
    const res = await request(server)
      .post(new URL(discovery.device_authorization_endpoint).pathname)
      .type('form')
      .send({ client_id: clientId, card_serial_number: persona.csn, birth_date: persona.birthDate })
      .expect(200)
    const body = res.body as { device_code: string; user_code: string }
    return { deviceCode: body.device_code, userCode: body.user_code }
  }

  const decide = (deviceCode: string, status: DeviceCodeStatus, userMessage?: string) => {
    const store = app.get(DeviceCodeStore)
    const record: DeviceCodeRecord = { ...(store.get(deviceCode) as DeviceCodeRecord), status, userMessage }
    store.save(record)
  }

  const statusOf = (deviceCode: string) => app.get(DeviceCodeStore).get(deviceCode)?.status

  const approvedCode = async (clientId: string, persona = SHAGGY) => {
    const code = await newCode(clientId, persona)
    decide(code.deviceCode, DeviceCodeStatus.Approved)
    return code
  }

  const assertion = (claims: { iss?: string; sub?: string; code?: string }, signer: string) => {
    const jwt = new SignJWT(claims.code === undefined ? {} : { code: claims.code })
      .setProtectedHeader({ alg: 'RS512' })
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
    if (claims.iss !== undefined) jwt.setIssuer(claims.iss)
    if (claims.sub !== undefined) jwt.setSubject(claims.sub)
    return jwt.sign(privateKeys[signer] ?? privateKeys[A])
  }

  const clientAssertion = (clientId: string, code?: string) =>
    assertion({ iss: clientId, sub: clientId, code }, clientId)

  const deviceCodeBody = async (clientId: string, deviceCode: string, userCode = '') =>
    form([
      ['grant_type', DEVICE_CODE_GRANT],
      ['device_code', deviceCode],
      ['code', userCode],
      ['client_id', clientId],
      ['client_assertion_type', ASSERTION_TYPE],
      ['client_assertion', await clientAssertion(clientId, userCode === '' ? undefined : userCode)],
    ])

  const refreshBody = async (clientId: string, refreshToken: string) =>
    form([
      ['grant_type', 'refresh_token'],
      ['client_id', clientId],
      ['client_assertion_type', ASSERTION_TYPE],
      ['client_assertion', await clientAssertion(clientId)],
      ['refresh_token', refreshToken],
    ])

  const post = (body: string | undefined, host?: string) => {
    const req = request(server).post(new URL(discovery.token_endpoint).pathname).type('form')
    if (host !== undefined) req.set('Host', host)
    return body === undefined ? req : req.send(body)
  }

  const exchange = async (clientId: string, code: { deviceCode: string; userCode: string }) =>
    post(await deviceCodeBody(clientId, code.deviceCode, code.userCode))

  const refresh = async (clientId: string, refreshToken: string) => post(await refreshBody(clientId, refreshToken))

  const tokensFor = async (clientId: string) => {
    const res = await exchange(clientId, await approvedCode(clientId))
    expect(res.status).toBe(200)
    return res.body as TokenBody
  }

  const requestLog = async (query: string) =>
    ((await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }).requests.filter(
      (entry) => entry.route === 'token'
    )

  const verify = async (jws: string) =>
    (await jwtVerify(jws, await importJWK(jwk), { algorithms: ['RS512'] })).payload as Claims

  const idTokenOf = async (token: TokenBody, clientId: string) => {
    const { header, plaintext } = decryptJwe(token.id_token, privateKeys[clientId] ?? privateKeys[A])
    return { header, claims: await verify(plaintext), jws: plaintext }
  }

  // Two-sided, so seconds-versus-milliseconds and a frozen clock both fail.
  const expectLiveClaims = async (token: TokenBody, clientId = A) => {
    const nowSeconds = Date.now() / 1000
    const claimsOf = [await verify(token.access_token), (await idTokenOf(token, clientId)).claims]
    for (const { iat, exp } of claimsOf as { iat: number; exp: number }[]) {
      expect(Math.abs(iat - nowSeconds)).toBeLessThan(5)
      expect(exp - iat).toBe(3600)
    }
  }

  const expectError = (res: request.Response, status: number, error: string, description: string) => {
    expect(res.status).toBe(status)
    expect(res.body as ErrorBody).toEqual({ error, error_description: description })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.headers.pragma).toBe('no-cache')
  }

  describe('flow and token formats', () => {
    it('answers pending before a decision', async () => {
      const code = await newCode(A)
      const res = await exchange(A, code)
      expectError(res, 400, 'authorization_pending', `Authorization pending for code ${code.deviceCode}`)
    })

    it('issues the six fields the app reads once the code is approved', async () => {
      const code = await newCode(A)
      expect((await exchange(A, code)).status).toBe(400)
      decide(code.deviceCode, DeviceCodeStatus.Approved)

      const res = await exchange(A, code)
      const body = res.body as TokenBody
      expect(res.status).toBe(200)
      expect(Object.keys(body).sort()).toEqual(SIX_FIELDS)
      expect(body.token_type).toBe('Bearer')
      expect(body.expires_in).toBe(3600)
      expect(body.scope).toBe(SCOPE)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers.pragma).toBe('no-cache')
      expect(Math.abs(Date.now() - new Date(res.headers.date).getTime())).toBeLessThan(5000)
      await expectLiveClaims(body)
    })

    it('signs the access token RS512 with azp, iss, iat, exp, sub and jti, live for the app', async () => {
      const { access_token: accessToken } = await tokensFor(A)
      const claims = await verify(accessToken)
      expect(Object.keys(claims).sort()).toEqual(['azp', 'exp', 'iat', 'iss', 'jti', 'sub'])
      expect(claims.azp).toBe(A)
      expect(claims.sub).toBe(A)
      expect(claims.iss).toBe(discovery.issuer)
      expect(claims.exp as number).toBeGreaterThan(Date.now() / 1000 + 30)
    })

    it('attributes a call that presents the access token as a bearer to the client', async () => {
      const { access_token: accessToken } = await tokensFor(A)
      await request(server)
        .get(new URL(discovery.jwks_uri).pathname)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200)

      const log = ((await request(server).get(`/__fake/requests?client_id=${A}`)).body as { requests: Entry[] })
        .requests
      expect(log.some((entry) => entry.route === 'jwks')).toBe(true)
    })

    it('issues a signed refresh token with exp and jti only', async () => {
      const { refresh_token: refreshToken } = await tokensFor(A)
      expect(decodeProtectedHeader(refreshToken)).toEqual({ alg: 'RS512', kid: jwk.kid })
      const claims = await verify(refreshToken)
      expect(Object.keys(claims).sort()).toEqual(['exp', 'jti'])
      const fiveYears = 5 * 365 * 24 * 3600
      expect(Math.abs((claims.exp as number) - (Date.now() / 1000 + fiveYears))).toBeLessThan(10 * 24 * 3600)
    })

    it('encrypts an RS512 id_token to the client key with the claims the app reads', async () => {
      const token = await tokensFor(A)
      const { header, claims } = await idTokenOf(token, A)

      expect(header).toEqual({ alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT', kid: KIDS[A] })
      expect(claims).toEqual({
        iat: expect.any(Number) as number,
        exp: expect.any(Number) as number,
        iss: discovery.issuer,
        sub: A,
        aud: A,
        jti: expect.any(String) as string,
        kid: jwk.kid,
        family_name: 'Rogers',
        given_name: 'Shaggy',
        bcsc_card_type: 'BC Services Card Photo',
        bcsc_account_type: 'BC Services Card with photo',
        acr: 3,
        bcsc_event: 'Authorization',
        bcsc_status_date: 1577934245,
        bcsc_devices_count: 1,
        bcsc_max_devices: 5,
        bcsc_reason: 'Approved by Agent',
        hasActivePersonCredential: false,
      })
      expect(Object.values(claims)).not.toContain(null)
      expect(claims).not.toHaveProperty('middle_name')
      expect((claims.exp as number) - (claims.iat as number)).toBe(3600)
    })

    it('sends only family_name for a mononym', async () => {
      app.get(IdentityStore).save({
        id: 'mono',
        cardType: CardType.Standalone,
        csn: 'C11111111',
        birthdate: '1990-01-01',
        givenName: '',
        familyName: 'Cher',
        address: {
          streetAddress: '1 Fake Street',
          locality: 'Victoria',
          region: 'BC',
          postalCode: 'V8W 0A0',
          country: 'CA',
        },
      })
      const { deviceCode } = await newCode(A)
      app.get(DeviceCodeStore).save({ ...app.get(DeviceCodeStore).get(deviceCode)!, identityId: 'mono' })
      decide(deviceCode, DeviceCodeStatus.Approved)

      const res = await post(await deviceCodeBody(A, deviceCode))
      const { claims } = await idTokenOf(res.body as TokenBody, A)
      expect(claims.family_name).toBe('Cher')
      expect(claims).not.toHaveProperty('given_name')
    })

    it("encrypts client B id_tokens to B's key on both grants", async () => {
      const first = await tokensFor(B)
      const refreshed = (await refresh(B, first.refresh_token)).body as TokenBody

      for (const token of [first, refreshed]) {
        const { header, claims } = await idTokenOf(token, B)
        expect(header.kid).toBe(KIDS[B])
        expect(claims.aud).toBe(B)
        expect(claims.sub).toBe(B)
        expect(() => decryptJwe(token.id_token, privateKeys[A])).toThrow()
      }
    })

    it('builds the issuer from the request host', async () => {
      const code = await approvedCode(A)
      const res = await post(await deviceCodeBody(A, code.deviceCode), '10.0.2.2:3000')
      const issuer = ((await request(server).get(DISCOVERY).set('Host', '10.0.2.2:3000')).body as Discovery).issuer
      const body = res.body as TokenBody
      expect(issuer).toContain('10.0.2.2:3000')
      expect(decodeJwt(body.access_token).iss).toBe(issuer)
      expect((await idTokenOf(body, A)).claims.iss).toBe(issuer)
    })
  })

  describe('decline', () => {
    it('answers invalid_grant with the decision message', async () => {
      const code = await newCode(A)
      decide(code.deviceCode, DeviceCodeStatus.Denied, 'Your ID could not be verified.')
      expectError(await exchange(A, code), 400, 'invalid_grant', 'Your ID could not be verified.')
    })

    it('answers invalid_grant naming the device code when there is no message', async () => {
      const code = await newCode(A)
      decide(code.deviceCode, DeviceCodeStatus.Denied)
      expectError(await exchange(A, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
    })
  })

  describe('without a confirmation code', () => {
    const noCodeBodies = async (clientId: string, deviceCode: string) => [
      await deviceCodeBody(clientId, deviceCode),
      form([
        ['grant_type', DEVICE_CODE_GRANT],
        ['device_code', deviceCode],
        ['client_id', clientId],
        ['client_assertion_type', ASSERTION_TYPE],
        ['client_assertion', await clientAssertion(clientId)],
      ]),
    ]

    it('is accepted, pending then approved, with an empty or a missing code field', async () => {
      const { deviceCode } = await newCode(A)
      for (const body of await noCodeBodies(A, deviceCode)) {
        expectError(await post(body), 400, 'authorization_pending', `Authorization pending for code ${deviceCode}`)
      }
      decide(deviceCode, DeviceCodeStatus.Approved)
      for (const body of await noCodeBodies(A, deviceCode)) {
        expect((await post(body)).status).toBe(200)
      }
    })
  })

  describe('refresh_token', () => {
    it('issues fresh tokens and keeps the refresh token and the status date', async () => {
      const first = await tokensFor(A)
      const res = await refresh(A, first.refresh_token)
      const body = res.body as TokenBody

      expect(res.status).toBe(200)
      expect(Object.keys(body).sort()).toEqual(SIX_FIELDS)
      expect(body.scope).toBe(SCOPE)
      expect(body.expires_in).toBe(3600)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.headers.pragma).toBe('no-cache')
      expect(body.refresh_token).toBe(first.refresh_token)
      expect(body.access_token).not.toBe(first.access_token)
      await expectLiveClaims(body)

      const before = await idTokenOf(first, A)
      const after = await idTokenOf(body, A)
      expect(after.jws).not.toBe(before.jws)
      expect(after.claims.jti).not.toBe(before.claims.jti)
      expect(after.claims.bcsc_status_date).toBe(1577934245)
    })

    it('answers an unknown refresh token with 401 invalid_token', async () => {
      expectError(await refresh(A, 'nope'), 401, 'invalid_token', 'Invalid refresh token: nope')
    })

    it('answers another client with 401 invalid_client and leaves the token usable', async () => {
      const { refresh_token: refreshToken } = await tokensFor(A)
      expectError(
        await refresh(B, refreshToken),
        401,
        'invalid_client',
        'Client does not own the presented refresh token'
      )
      expect((await refresh(A, refreshToken)).status).toBe(200)
    })
  })

  describe('refresh-token lifetime', () => {
    const T0 = new Date('2031-06-07T08:09:10.000Z')
    const T0_SECONDS = T0.getTime() / 1000
    const LIFETIME = 60

    const pin = (at: Date | number) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(at)
    }
    const at = (offsetMs: number) => new Date(T0.getTime() + offsetMs)

    const setLifetime = (selector: Record<string, string>, seconds: unknown = LIFETIME) =>
      request(server).put(LIFETIME_PATH).query(selector).send({ refresh_token_seconds: seconds })

    const expOf = (token: TokenBody) => decodeJwt(token.refresh_token).exp as number
    const storedClient = (clientId: string) => app.get(ClientStore).get(clientId)

    // The app's own rule (token-expiry.ts), written out so the test does not call the fake's code.
    const appCallsExpired = (token: TokenBody, now: Date) => now.getTime() >= expOf(token) * 1000 - APP_EXPIRY_BUFFER_MS

    it('gives a client its lifetime, stored to the same second, and leaves a client without a setting at five years', async () => {
      pin(T0)
      const code = await newCode(A)
      const set = await setLifetime({ usercode: code.userCode })
      expect(set.status).toBe(200)
      expect(set.body).toEqual({ client_id: A, refresh_token_seconds: LIFETIME })
      decide(code.deviceCode, DeviceCodeStatus.Approved)

      const res = await exchange(A, code)
      const token = res.body as TokenBody
      expect(res.status).toBe(200)
      expect(Object.keys(token).sort()).toEqual(SIX_FIELDS)
      expect(Object.keys(decodeJwt(token.refresh_token)).sort()).toEqual(['exp', 'jti'])
      expect(expOf(token)).toBe(T0_SECONDS + LIFETIME)
      expect(app.get(TokenStore).get(token.refresh_token)?.expiresAt.getTime()).toBe(expOf(token) * 1000)
      expect(appCallsExpired(token, T0)).toBe(false)
      expect(appCallsExpired(token, at(APP_EXPIRY_BUFFER_MS))).toBe(true)

      const other = await tokensFor(B)
      expect(expOf(other)).toBe(T0_SECONDS + FIVE_YEARS_SECONDS)

      const SECOND_LIFETIME = 120
      await setLifetime({ client_id: A }, SECOND_LIFETIME).expect(200)
      const second = (await exchange(A, await approvedCode(A))).body as TokenBody
      expect(expOf(second)).toBe(T0_SECONDS + SECOND_LIFETIME)
      expect(app.get(TokenStore).get(second.refresh_token)?.expiresAt.getTime()).toBe(expOf(second) * 1000)
      expect(app.get(TokenStore).get(token.refresh_token)?.expiresAt.getTime()).toBe((T0_SECONDS + LIFETIME) * 1000)
    })

    it('applies to the exchange after the setting, not to a token already issued', async () => {
      pin(T0)
      const early = await tokensFor(A)
      const originalEnd = app.get(TokenStore).get(early.refresh_token)?.expiresAt.getTime()
      expect(originalEnd).toBe((T0_SECONDS + FIVE_YEARS_SECONDS) * 1000)
      expect(await setLifetime({ client_id: A })).toMatchObject({ status: 200 })

      const later = at((LIFETIME + 1) * 1000)
      pin(later)
      const refreshed = await refresh(A, early.refresh_token)
      expect(refreshed.status).toBe(200)
      expect((refreshed.body as TokenBody).refresh_token).toBe(early.refresh_token)
      expect(app.get(TokenStore).get(early.refresh_token)?.expiresAt.getTime()).toBe(originalEnd)

      // A successful refresh completes the newest approved code, so each exchange needs its own.
      const fresh = (await exchange(A, await approvedCode(A))).body as TokenBody
      expect(expOf(fresh)).toBe(later.getTime() / 1000 + LIFETIME)
      const bystander = await tokensFor(B)
      expect(expOf(bystander)).toBe(later.getTime() / 1000 + FIVE_YEARS_SECONDS)
    })

    it('is cleared by a reset of that client only, and then by a global reset', async () => {
      pin(T0)
      await setLifetime({ client_id: A }).expect(200)
      await setLifetime({ client_id: B }).expect(200)
      expect(storedClient(A)?.refreshTokenSeconds).toBe(LIFETIME)

      await request(server).post('/__fake/reset').query({ client_id: A }).expect(204)
      expect(storedClient(A)).toBeUndefined()
      expect(storedClient(B)?.refreshTokenSeconds).toBe(LIFETIME)
      register(A, DEVICE_KEY_A)
      expect(expOf(await tokensFor(A))).toBe(T0_SECONDS + FIVE_YEARS_SECONDS)
      expect(expOf(await tokensFor(B))).toBe(T0_SECONDS + LIFETIME)

      await request(server).post('/__fake/reset').expect(204)
      expect(storedClient(A)).toBeUndefined()
      expect(storedClient(B)).toBeUndefined()
      register(A, DEVICE_KEY_A)
      register(B, DEVICE_KEY_B)
      expect(expOf(await tokensFor(A))).toBe(T0_SECONDS + FIVE_YEARS_SECONDS)
      expect(expOf(await tokensFor(B))).toBe(T0_SECONDS + FIVE_YEARS_SECONDS)
    })

    describe('a refresh token past its exp', () => {
      const issueShort = async () => {
        pin(T0)
        await setLifetime({ client_id: A }).expect(200)
        return tokensFor(A)
      }

      it('is refused 401 invalid_token just after exp, and writes nothing', async () => {
        const token = await issueShort()
        const exp = expOf(token) * 1000

        pin(exp)
        expect((await refresh(A, token.refresh_token)).status).toBe(200)

        const pending = await approvedCode(A)
        const tokenWrites = [
          vi.spyOn(app.get(TokenStore), 'save'),
          vi.spyOn(app.get(TokenStore), 'saveAccessToken'),
          vi.spyOn(app.get(TokenStore), 'delete'),
        ]
        const codeWrites = [vi.spyOn(app.get(DeviceCodeStore), 'save'), vi.spyOn(app.get(DeviceCodeStore), 'delete')]

        pin(exp + 1)
        const res = await refresh(A, token.refresh_token)
        expectError(res, 401, 'invalid_token', `Invalid refresh token: ${token.refresh_token}`)
        expect(Object.values(res.body as ErrorBody).every((value) => typeof value === 'string')).toBe(true)
        expect(statusOf(pending.deviceCode)).toBe(DeviceCodeStatus.Approved)
        expect(app.get(TokenStore).get(token.refresh_token)).toBeDefined()
        for (const write of [...tokenWrites, ...codeWrites]) expect(write).not.toHaveBeenCalled()
      })

      it('is refused as unknown, not as foreign, when another client presents it', async () => {
        const token = await issueShort()
        const other = await tokensFor(B)

        pin(expOf(token) * 1000 + 1)
        expectError(
          await refresh(B, token.refresh_token),
          401,
          'invalid_token',
          `Invalid refresh token: ${token.refresh_token}`
        )
        expect((await refresh(B, other.refresh_token)).status).toBe(200)
      })
    })

    describe('the control over HTTP', () => {
      it.each([['null'], ['5'], ['"x"']])(
        'has the framework refuse the JSON scalar %s before the service',
        async (raw) => {
          const res = await request(server)
            .put(LIFETIME_PATH)
            .query({ client_id: A })
            .set('Content-Type', 'application/json')
            .send(raw)
          expect(res.status).toBe(400)
          expect(res.body).toEqual({
            message: expect.stringContaining('is not valid JSON') as string,
            error: 'Bad Request',
            statusCode: 400,
          })
          expect(storedClient(A)?.refreshTokenSeconds).toBeUndefined()

          // Without the route the scalar would still be refused, so also prove a valid body reaches it.
          const accepted = await setLifetime({ client_id: A })
          expect([accepted.status, accepted.body]).toEqual([200, { client_id: A, refresh_token_seconds: LIFETIME }])
        }
      )

      it('answers an invalid object 400 invalid_request and an unknown client 404', async () => {
        const bad = await setLifetime({ client_id: A }, 0)
        expect(bad.status).toBe(400)
        expect(bad.body).toEqual({
          error: 'invalid_request',
          error_description: `refresh_token_seconds must be an integer from 1 to ${FIVE_YEARS_SECONDS}`,
        })
        expect(storedClient(A)?.refreshTokenSeconds).toBeUndefined()

        const unknown = await setLifetime({ client_id: 'nobody' })
        expect([unknown.status, unknown.body]).toEqual([404, { error: 'unknown_client' }])
      })

      it('is absent from every request log bucket', async () => {
        await tokensFor(A)
        await setLifetime({ client_id: A }).expect(200)
        await setLifetime({ client_id: 'nobody' }).expect(404)

        const logOf = async (query: Record<string, string>) =>
          ((await request(server).get('/__fake/requests').query(query).expect(200)).body as { requests: Entry[] })
            .requests
        const own = await logOf({ client_id: A })
        expect(own.some((entry) => entry.route === 'token')).toBe(true)
        for (const entries of [own, await logOf({ unattributed: 'true' })]) {
          expect(entries.filter((entry) => entry.path.includes('token-lifetime'))).toEqual([])
        }
      })
    })
  })

  describe('input and client authentication', () => {
    const grantTypeBodies = () => [
      form([['client_id', A]]),
      form([
        ['grant_type', ''],
        ['client_id', A],
      ]),
      form([
        ['grant_type', 'a'],
        ['grant_type', 'b'],
        ['client_id', A],
      ]),
    ]

    it('answers a missing, empty or repeated grant_type with invalid_request', async () => {
      for (const body of grantTypeBodies()) {
        expectError(await post(body), 400, 'invalid_request', 'Missing grant type')
      }
    })

    it('answers any other grant with unsupported_grant_type', async () => {
      const res = await post(
        form([
          ['grant_type', 'password'],
          ['client_id', A],
        ])
      )
      expectError(res, 400, 'unsupported_grant_type', 'Unsupported grant type: password')
    })

    it('answers a missing, empty or repeated device_code with invalid_grant', async () => {
      const cases: [string, string][] = [
        ['', 'Invalid device code: null'],
        ['&device_code=', 'Invalid device code: '],
        ['&device_code=x&device_code=y', 'Invalid device code: null'],
      ]
      for (const [fields, description] of cases) {
        const res = await post(`grant_type=${DEVICE_CODE_GRANT}&client_id=${A}${fields}`)
        expectError(res, 400, 'invalid_grant', description)
      }
    })

    it('answers a missing refresh_token with 401 invalid_token', async () => {
      const res = await post(`grant_type=refresh_token&client_id=${A}`)
      expectError(res, 401, 'invalid_token', 'Invalid refresh token: null')
    })

    it('checks the client before the grant type', async () => {
      const res = await post(form([['client_id', 'unregistered']]))
      expect(res.status).toBe(401)
    })

    it('authenticates an assertion with sub and no iss, but attributes the call only by iss', async () => {
      const exchangeAs = async (claims: { iss?: string; sub?: string }) => {
        const code = await approvedCode(A)
        return post(
          form([
            ['grant_type', DEVICE_CODE_GRANT],
            ['device_code', code.deviceCode],
            ['client_assertion', await assertion(claims, A)],
          ])
        )
      }

      expect((await exchangeAs({ iss: A })).status).toBe(200)
      expect(await requestLog(`?client_id=${A}`)).toHaveLength(1)
      expect(await requestLog('?unattributed=true')).toHaveLength(0)

      expect((await exchangeAs({ sub: A })).status).toBe(200)
      expect(await requestLog(`?client_id=${A}`)).toHaveLength(1)
      expect(await requestLog('?unattributed=true')).toHaveLength(1)
    })

    it('does not give a sub-only assertion the scenarios of the client whose bearer it carries', async () => {
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'token', client_id: B, fault: { status: 503 }, lifetime: 'once' })
        .expect(200)
      const code = await approvedCode(A)

      const res = await post(
        form([
          ['grant_type', DEVICE_CODE_GRANT],
          ['device_code', code.deviceCode],
          ['client_assertion', await assertion({ sub: A }, A)],
        ])
      ).set('Authorization', `Bearer rat-${B}`)

      expect(res.status).toBe(200)
      expect(await requestLog('?unattributed=true')).toHaveLength(1)
      expect(await requestLog(`?client_id=${B}`)).toHaveLength(0)
      expect((await exchange(B, await approvedCode(B))).status).toBe(503)
    })

    it('prefers the form client_id over a conflicting assertion', async () => {
      const code = await approvedCode(A)
      const body = form([
        ['grant_type', DEVICE_CODE_GRANT],
        ['device_code', code.deviceCode],
        ['client_id', A],
        ['client_assertion', await clientAssertion(B)],
      ])
      expect((await post(body)).status).toBe(200)
      expect(await requestLog(`?client_id=${A}`)).toHaveLength(1)
      expect(await requestLog(`?client_id=${B}`)).toHaveLength(0)
    })

    it('answers an unreadable assertion with no client_id with 401 invalid_client', async () => {
      const res = await post(form([['client_assertion', 'not-a-jwt']]))
      expectError(res, 401, 'invalid_client', 'Bad client credentials')
      expect(await requestLog('?unattributed=true')).toMatchObject([{ status: 401 }])
    })

    it('answers no client at all with 401 invalid_client', async () => {
      expectError(await post(form([['grant_type', 'refresh_token']])), 401, 'invalid_client', 'Bad client credentials')
      expectError(await post(undefined), 401, 'invalid_client', 'Bad client credentials')
      expect(await requestLog('?unattributed=true')).toHaveLength(2)
    })

    it('answers an unregistered client that presents an assertion with 401 unauthorized', async () => {
      const body = form([
        ['grant_type', 'refresh_token'],
        ['client_id', 'client-x'],
        ['client_assertion', await assertion({ iss: 'client-x', sub: 'client-x' }, A)],
      ])
      expectError(await post(body), 401, 'unauthorized', 'Could not find client: client-x')
      expect(await requestLog('?client_id=client-x')).toMatchObject([{ status: 401 }])
    })

    it('answers an unregistered client_id with no assertion with 401 invalid_client', async () => {
      const res = await post(
        form([
          ['grant_type', 'refresh_token'],
          ['client_id', 'client-x'],
        ])
      )
      expectError(res, 401, 'invalid_client', 'Bad client credentials')
    })
  })

  describe('state', () => {
    it('answers another client presenting an approved device code with invalid_grant', async () => {
      const code = await approvedCode(A)
      expectError(await exchange(B, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
      expect((await exchange(A, code)).status).toBe(200)
    })

    it('lets an approved code be exchanged twice, each time for a new refresh token', async () => {
      const code = await approvedCode(A)
      const first = (await exchange(A, code)).body as TokenBody
      const second = (await exchange(A, code)).body as TokenBody
      expect(second.refresh_token).not.toBe(first.refresh_token)
      expect((await refresh(A, first.refresh_token)).status).toBe(200)
      expect((await refresh(A, second.refresh_token)).status).toBe(200)
    })

    it('completes only the newest registration of the refreshing client', async () => {
      const a1 = await approvedCode(A)
      const a2 = await approvedCode(A)
      const b1 = await approvedCode(B)
      const { refresh_token: refreshToken } = (await exchange(A, a1)).body as TokenBody

      expect((await refresh(A, refreshToken)).status).toBe(200)

      expect([a1, a2, b1].map((code) => statusOf(code.deviceCode))).toEqual([
        DeviceCodeStatus.Approved,
        DeviceCodeStatus.Completed,
        DeviceCodeStatus.Approved,
      ])
      expect((await exchange(A, a1)).status).toBe(200)
      expectError(await exchange(A, a2), 400, 'invalid_grant', `Invalid device code: ${a2.deviceCode}`)
      expect((await exchange(B, b1)).status).toBe(200)
      expect(app.get(DeviceCodeStore).getByUserCode(a2.userCode)?.status).toBe(DeviceCodeStatus.Completed)
    })

    it('completes the newest approved registration and leaves a newer pending one pending', async () => {
      const a1 = await approvedCode(A)
      const a2 = await newCode(A)
      const { refresh_token: refreshToken } = (await exchange(A, a1)).body as TokenBody

      expect((await refresh(A, refreshToken)).status).toBe(200)

      expect(statusOf(a1.deviceCode)).toBe(DeviceCodeStatus.Completed)
      expect(statusOf(a2.deviceCode)).toBe(DeviceCodeStatus.Pending)
    })
  })

  describe('a decision from the test API', () => {
    const decideByApi = (userCode: string, decision: 'APPROVE' | 'DECLINE' = 'APPROVE') =>
      request(server)
        .post(`/test/idv/v1/verifications/${userCode}/decision`)
        .send({ channel: 'COUNTER', decision, userMessage: 'Not today', internalComment: 'Declined by test' })

    it('is redeemed, refreshed, and then refused as a finished registration', async () => {
      const code = await newCode(A)
      expect((await decideByApi(code.userCode)).body).toEqual({ status: 'VERIFIED' })

      const issued = await exchange(A, code)
      expect(issued.status).toBe(200)
      const { refresh_token: refreshToken } = issued.body as TokenBody
      expect((await refresh(A, refreshToken)).status).toBe(200)
      expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Completed)

      const again = await decideByApi(code.userCode)
      expect(again.status).toBe(400)
      expect(again.text).toBe('')
      expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Completed)
      expectError(await exchange(A, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
    })

    it('answers a decline with the message the agent gave', async () => {
      const code = await newCode(A)
      expect((await decideByApi(code.userCode, 'DECLINE')).body).toEqual({ status: 'DECLINED' })
      expectError(await exchange(A, code), 400, 'invalid_grant', 'Not today')
    })
  })

  describe('a key the id_token cannot be encrypted to', () => {
    it('answers 500 and writes nothing on a device_code exchange, then recovers', async () => {
      register(A, DEVICE_KEY_A, { n: '' })
      const code = await approvedCode(A)
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')
      const accessTokenSave = vi.spyOn(app.get(TokenStore), 'saveAccessToken')
      const codeSave = vi.spyOn(app.get(DeviceCodeStore), 'save')

      const res = await exchange(A, code)
      expectError(res, 500, 'server_error', 'server_error')
      expect(tokenSave).not.toHaveBeenCalled()
      expect(accessTokenSave).not.toHaveBeenCalled()
      expect(codeSave).not.toHaveBeenCalled()
      expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Approved)

      register(A, DEVICE_KEY_A)
      expect((await exchange(A, code)).status).toBe(200)
    })

    it('answers 500 and writes no grant when the refresh token cannot be signed', async () => {
      const code = await approvedCode(A)
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')
      vi.spyOn(app.get(CryptoService), 'signUnfaulted').mockRejectedValueOnce(new Error('no key'))

      expectError(await exchange(A, code), 500, 'server_error', 'server_error')
      expect(tokenSave).not.toHaveBeenCalled()
    })

    it('answers 500 and completes nothing on a refresh, then recovers', async () => {
      const code = await approvedCode(A)
      const first = (await exchange(A, code)).body as TokenBody
      register(A, DEVICE_KEY_A, { n: '' })
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')
      const accessTokenSave = vi.spyOn(app.get(TokenStore), 'saveAccessToken')
      const codeSave = vi.spyOn(app.get(DeviceCodeStore), 'save')

      const res = await refresh(A, first.refresh_token)
      expectError(res, 500, 'server_error', 'server_error')
      expect(tokenSave).not.toHaveBeenCalled()
      expect(accessTokenSave).not.toHaveBeenCalled()
      expect(codeSave).not.toHaveBeenCalled()
      expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Approved)

      register(A, DEVICE_KEY_A)
      const retry = await refresh(A, first.refresh_token)
      expect(retry.status).toBe(200)
      expect((retry.body as TokenBody).refresh_token).toBe(first.refresh_token)
      expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Completed)
    })
  })

  describe('scenarios', () => {
    it('faults only the targeted client, once, and logs each outcome under its client', async () => {
      const codeA = await approvedCode(A)
      const codeB = await approvedCode(B)
      const set = await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'token', client_id: A, fault: { status: 503 }, lifetime: 'once' })
        .expect(200)
      const scenarioId = (set.body as { id: string }).id

      expect((await exchange(A, codeA)).status).toBe(503)
      expect(((await exchange(B, codeB)).body as TokenBody).access_token).toEqual(expect.any(String))
      expect(((await exchange(A, codeA)).body as TokenBody).access_token).toEqual(expect.any(String))

      expect(await requestLog(`?client_id=${A}`)).toMatchObject([
        { method: 'POST', path: new URL(discovery.token_endpoint).pathname, status: 200, scenario: null },
        { status: 503, scenario: scenarioId },
      ])
      expect(await requestLog(`?client_id=${B}`)).toMatchObject([{ status: 200, scenario: null }])
      expect(await requestLog('?unattributed=true')).toEqual([])
    })
  })

  describe('check order', () => {
    it("answers another client's pending code as an invalid code", async () => {
      const code = await newCode(A)
      expectError(await exchange(B, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
    })

    it("answers another client's declined code as an invalid code, not the decision message", async () => {
      const code = await newCode(A)
      decide(code.deviceCode, DeviceCodeStatus.Denied, 'Your ID could not be verified.')
      expectError(await exchange(B, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
    })

    it('answers an unknown non-empty device_code with the code in the message', async () => {
      const res = await post(`grant_type=${DEVICE_CODE_GRANT}&client_id=${A}&device_code=no-such-code`)
      expectError(res, 400, 'invalid_grant', 'Invalid device code: no-such-code')
    })

    it('reads the decision message only from a declined code that has one', async () => {
      const completed = await newCode(A)
      decide(completed.deviceCode, DeviceCodeStatus.Completed, 'Left over from a decline.')
      expectError(await exchange(A, completed), 400, 'invalid_grant', `Invalid device code: ${completed.deviceCode}`)

      const emptyMessage = await newCode(A)
      decide(emptyMessage.deviceCode, DeviceCodeStatus.Denied, '')
      expectError(
        await exchange(A, emptyMessage),
        400,
        'invalid_grant',
        `Invalid device code: ${emptyMessage.deviceCode}`
      )

      const approved = await newCode(A)
      decide(approved.deviceCode, DeviceCodeStatus.Approved, 'Left over from a decline.')
      expect((await exchange(A, approved)).status).toBe(200)
    })

    it('answers an approved code with no identity as invalid and writes nothing', async () => {
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')
      const accessTokenSave = vi.spyOn(app.get(TokenStore), 'saveAccessToken')
      for (const identityId of [undefined, 'ghost']) {
        const code = await approvedCode(A)
        const store = app.get(DeviceCodeStore)
        store.save({ ...(store.get(code.deviceCode) as DeviceCodeRecord), identityId })
        expectError(await exchange(A, code), 400, 'invalid_grant', `Invalid device code: ${code.deviceCode}`)
        expect(statusOf(code.deviceCode)).toBe(DeviceCodeStatus.Approved)
      }
      expect(tokenSave).not.toHaveBeenCalled()
      expect(accessTokenSave).not.toHaveBeenCalled()
    })

    it('answers an empty or repeated refresh_token with 401 invalid_token', async () => {
      const cases: [string, string][] = [
        ['refresh_token=', 'Invalid refresh token: '],
        ['refresh_token=x&refresh_token=y', 'Invalid refresh token: null'],
      ]
      for (const [fields, description] of cases) {
        const res = await post(`grant_type=refresh_token&client_id=${A}&${fields}`)
        expectError(res, 401, 'invalid_token', description)
      }
    })

    it('checks the owner of a refresh token before its identity, and writes nothing for a missing identity', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(PINNED_NOW)
      const codeA = await approvedCode(A)
      const codeB = await approvedCode(B)
      app.get(TokenStore).save({
        refreshToken: 'rt-ghost',
        clientId: A,
        identityId: 'ghost',
        expiresAt: GRANT_END,
      })
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')
      const accessTokenSave = vi.spyOn(app.get(TokenStore), 'saveAccessToken')

      expectError(
        await refresh(B, 'rt-ghost'),
        401,
        'invalid_client',
        'Client does not own the presented refresh token'
      )
      expectError(await refresh(A, 'rt-ghost'), 401, 'invalid_token', 'Invalid refresh token: rt-ghost')
      expect(tokenSave).not.toHaveBeenCalled()
      expect(accessTokenSave).not.toHaveBeenCalled()
      expect(statusOf(codeA.deviceCode)).toBe(DeviceCodeStatus.Approved)
      expect(statusOf(codeB.deviceCode)).toBe(DeviceCodeStatus.Approved)
    })
  })

  describe('the device count', () => {
    const C = 'client-c'
    const D = 'client-d'
    const countOf = async (token: TokenBody, clientId: string) =>
      (await idTokenOf(token, clientId)).claims.bcsc_devices_count
    const enrolled = async (clientId: string, persona = SHAGGY) =>
      (await exchange(clientId, await approvedCode(clientId, persona))).body as TokenBody
    const setMobileApp = (clientId: string, mobileApp: MobileAppState) => {
      const store = app.get(ClientStore)
      store.save({ ...(store.get(clientId) as ClientRegistration), mobileApp })
    }

    it('counts every device enrolled for the identity', async () => {
      const a = await enrolled(A)
      expect(await countOf(a, A)).toBe(1)
      expect(await countOf(await enrolled(B), B)).toBe(2)
      expect(await countOf((await refresh(A, a.refresh_token)).body as TokenBody, A)).toBe(2)
    })

    it('leaves out a client with only a pending registration, and another persona’s device', async () => {
      register(C, DEVICE_KEY_A)
      register(D, DEVICE_KEY_A)
      await newCode(C)
      expect(await countOf(await enrolled(A), A)).toBe(1)
      expect(await countOf(await enrolled(D, VELMA), D)).toBe(1)
      expect(await countOf(await enrolled(B), B)).toBe(2)
    })

    it('counts a client once when it has two approved registrations', async () => {
      await approvedCode(A)
      expect(await countOf(await enrolled(A), A)).toBe(1)
      expect(await countOf(await enrolled(B), B)).toBe(2)
    })

    it('keeps each persona’s count when a device starts another persona’s registration and refreshes', async () => {
      register(D, DEVICE_KEY_A)
      const a = await enrolled(A)
      const d = await enrolled(D, VELMA)
      const velmaCode = await newCode(A, VELMA)

      expect(await countOf((await refresh(A, a.refresh_token)).body as TokenBody, A)).toBe(1)
      expect(statusOf(velmaCode.deviceCode)).toBe(DeviceCodeStatus.Pending)
      expect(await countOf((await refresh(D, d.refresh_token)).body as TokenBody, D)).toBe(1)
      const page = await request(server)
        .get(new URL(discovery.account_devices_endpoint).pathname)
        .set('Authorization', `Bearer ${a.access_token}`)
      expect(page.text.split('\n').filter((line) => line.startsWith('<li>'))).toHaveLength(1)
    })

    it('drops a suspended device and then a lapsed one', async () => {
      const a = await enrolled(A)
      const b = await enrolled(B)
      setMobileApp(B, { status: MobileAppStatus.Suspended })
      expect(await countOf((await refresh(A, a.refresh_token)).body as TokenBody, A)).toBe(1)
      expect(await countOf((await refresh(B, b.refresh_token)).body as TokenBody, B)).toBe(1)

      setMobileApp(A, { status: MobileAppStatus.Activated, expiresAt: new Date(Date.now() - 1000) })
      expect(await countOf((await refresh(A, a.refresh_token)).body as TokenBody, A)).toBe(0)
      expect(await countOf((await refresh(B, b.refresh_token)).body as TokenBody, B)).toBe(0)
    })
  })

  describe('stored grant', () => {
    const expectAccessRecord = (body: TokenBody, identityId: string, grantExpiresAt: Date) => {
      const record = app.get(TokenStore).getAccessToken(body.access_token)
      expect(record).toEqual({
        accessToken: body.access_token,
        clientId: A,
        identityId,
        expiresAt: new Date((decodeJwt(body.access_token).exp ?? 0) * 1000),
        grantExpiresAt,
      })
      expect(record?.grantExpiresAt.getTime()).toBe(grantExpiresAt.getTime())
    }

    it('stores the refresh token and the access token an exchange issues', async () => {
      const code = await approvedCode(A)
      const identityId = app.get(DeviceCodeStore).get(code.deviceCode)?.identityId as string
      const body = (await exchange(A, code)).body as TokenBody

      const grant = app.get(TokenStore).get(body.refresh_token)
      expect(grant).toEqual({
        refreshToken: body.refresh_token,
        clientId: A,
        identityId,
        expiresAt: new Date((decodeJwt(body.refresh_token).exp ?? 0) * 1000),
      })
      expectAccessRecord(body, identityId, (grant as { expiresAt: Date }).expiresAt)
    })

    it('leaves the stored grant alone on a refresh and carries its expiry to the access token', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(PINNED_NOW)
      const first = await tokensFor(A)
      const stored = app.get(TokenStore).get(first.refresh_token) as NonNullable<ReturnType<TokenStore['get']>>
      const grantExpiresAt = GRANT_END
      app.get(TokenStore).save({ ...stored, expiresAt: grantExpiresAt })
      const snapshot = { ...stored, expiresAt: grantExpiresAt.getTime() }
      const tokenSave = vi.spyOn(app.get(TokenStore), 'save')

      const body = (await refresh(A, first.refresh_token)).body as TokenBody

      expect(tokenSave).not.toHaveBeenCalled()
      const after = app.get(TokenStore).get(first.refresh_token)
      expect({ ...after, expiresAt: after?.expiresAt.getTime() }).toEqual(snapshot)
      expectAccessRecord(body, stored.identityId, grantExpiresAt)
      expect(app.get(TokenStore).getAccessToken(body.access_token)?.grantExpiresAt.getTime()).toBe(GRANT_END.getTime())
    })
  })
})
