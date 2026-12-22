import { createPrivateKey, generateKeyPairSync } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { createLocalJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify, UnsecuredJWT } from 'jose'
import request from 'supertest'

import { CryptoService } from '../src/app/crypto/services/crypto.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { SEED_IDENTITIES } from '../src/common/store/identity.store.js'
import { TokenStore } from '../src/common/store/token.store.js'
import { AppConfig } from '../src/config/app-config.js'
import { decryptJwe, JweDecryptError } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B, iosShapedJwk } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

interface NonceBody {
  nonce: string
}

describe('registration nonces (e2e)', () => {
  let app: NestExpressApplication

  beforeAll(async () => {
    app = await createTestApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('answers POST /device/nonces/android with 200 and an unpadded base64url nonce', async () => {
    const res = await request(app.getHttpServer())
      .post('/device/nonces/android')
      .type('form')
      .send({ device_id: 'abc' })
    expect(res.status).toBe(200)
    expect((res.body as NonceBody).nonce).toMatch(/^[A-Za-z0-9_-]{32}$/)
  })
  it('returns a fresh nonce on every call', async () => {
    const first = await request(app.getHttpServer())
      .post('/device/nonces/android')
      .type('form')
      .send({ device_id: 'abc' })
    const second = await request(app.getHttpServer())
      .post('/device/nonces/android')
      .type('form')
      .send({ device_id: 'abc' })
    for (const res of [first, second]) {
      expect(res.status).toBe(200)
      expect((res.body as NonceBody).nonce).toMatch(/^[A-Za-z0-9_-]{32}$/)
    }
    expect((first.body as NonceBody).nonce).not.toBe((second.body as NonceBody).nonce)
  })
  it('does not validate device_id or the OS', async () => {
    const noDevice = await request(app.getHttpServer()).post('/device/nonces/android')
    expect(noDevice.status).toBe(200)
    const unknownOs = await request(app.getHttpServer())
      .post('/device/nonces/plan9')
      .type('form')
      .send({ device_id: 'abc' })
    expect(unknownOs.status).toBe(200)
  })
})

type Jwk = Record<string, string>
type Registration = {
  client_id: string
  client_id_issued_at: number
  registration_access_token: string
  registration_client_uri: string
  client_name?: string
  jwks: { keys: Jwk[] }
} & Record<string, unknown>
type ErrorBody = { error: string; error_description: string }
type LogBody = { requests: { route: string; status: number | null }[] }

const DISCOVERY = '/device/.well-known/openid-configuration'
const JSON_UTF8 = 'application/json; charset=utf-8'

// The members and types of the app's RegistrationResponseData (useRegistrationApi.tsx).
const APP_RESPONSE_SHAPE: Record<string, string> = {
  client_id: 'string',
  client_id_issued_at: 'number',
  registration_access_token: 'string',
  registration_client_uri: 'string',
  redirect_uris: 'array',
  client_name: 'string',
  token_endpoint_auth_method: 'string',
  scope: 'string',
  grant_types: 'array',
  response_types: 'array',
  jwks: 'object',
  request_object_signing_alg: 'string',
  userinfo_signed_response_alg: 'string',
  userinfo_encrypted_response_alg: 'string',
  userinfo_encrypted_response_enc: 'string',
  id_token_signed_response_alg: 'string',
  id_token_encrypted_response_alg: 'string',
  id_token_encrypted_response_enc: 'string',
  token_endpoint_auth_signing_alg: 'string',
  default_max_age: 'number',
  require_auth_time: 'boolean',
  default_acr_values: 'array',
}

const typeOf = (value: unknown) => (Array.isArray(value) ? 'array' : typeof value)

// Copies the app's normalizeModulus (utils/jwk-modulus.ts): decode base64 or base64url, strip leading zero bytes.
const normalizeModulus = (n: string): string => {
  const bytes = Buffer.from(n, 'base64')
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0) start++
  return bytes.subarray(start).toString('base64url')
}

// Copies the app's getRegistrationTokenClientId (utils/registration-token.ts): `aud` as a string or one-element array.
const clientIdOfToken = (token: string): string | undefined => {
  const { aud } = decodeJwt(token)
  const candidate = Array.isArray(aud) && aud.length === 1 ? aud[0] : aud
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : undefined
}

// The app's isUnusableClientIdError (utils/registration-token.ts) matches the `Could not find client` prefix, and
// formatIasAxiosResponseError needs `error` and `error_description` to be strings.
const expectCouldNotFindClient = (res: { status: number; body: unknown }, clientId: string) => {
  expect(res.status).toBe(401)
  expect(res.body).toEqual({ error: 'unauthorized', error_description: `Could not find client: ${clientId}` })
}

const deviceInfo = (attestation: string) => new UnsecuredJWT({ attestation }).encode()

const registrationBody = (jwk: Jwk, overrides: Record<string, unknown> = {}) => ({
  client_name: 'Pixel 9',
  redirect_uris: ['http://localhost:8080/'],
  grant_types: ['authorization_code'],
  token_endpoint_auth_method: 'private_key_jwt',
  jwks: { keys: [jwk] },
  device_info: deviceInfo('attestation-1'),
  application_type: 'native',
  ...overrides,
})

const withBearer = (token: string | undefined) => (token === undefined ? {} : { Authorization: `Bearer ${token}` })

describe('dynamic client registration (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let registrationPath: string

  const keyA = androidShapedJwk(DEVICE_KEY_A, 'kid-a')
  const keyB = androidShapedJwk(DEVICE_KEY_B, 'kid-b')
  const iosKeyA = iosShapedJwk(DEVICE_KEY_A, 'kid-ios-a')

  const post = (body: unknown, host = 'localhost:3000') =>
    request(server).post(registrationPath).set('Host', host).set('Content-Type', JSON_UTF8).send(JSON.stringify(body))
  const get = (clientId: string, token?: string, host = 'localhost:3000') =>
    request(server).get(`${registrationPath}/${clientId}`).set('Host', host).set(withBearer(token))
  const put = (clientId: string, token: string | undefined, body: unknown, host = 'localhost:3000') =>
    request(server)
      .put(`${registrationPath}/${clientId}`)
      .set('Host', host)
      .set(withBearer(token))
      .set('Content-Type', JSON_UTF8)
      .send(JSON.stringify(body))
  const del = (clientId: string, token?: string) =>
    request(server).delete(`${registrationPath}/${clientId}`).set(withBearer(token))

  const register = async (body: unknown = registrationBody(keyA)) => {
    const res = await post(body)
    expect(res.status).toBe(201)
    return res.body as Registration
  }
  const update = async (registered: Registration, body: unknown, host?: string) => {
    const res = await put(registered.client_id, registered.registration_access_token, body, host)
    expect(res.status).toBe(200)
    return res.body as Registration
  }
  const kids = (registration: Registration) => registration.jwks.keys.map((key) => key.kid)

  beforeAll(async () => {
    app = await createTestApp({
      customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({})),
    })
    server = app.getHttpServer()
    const discovery = await request(server).get(DISCOVERY)
    registrationPath = new URL((discovery.body as { registration_endpoint: string }).registration_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  describe('register', () => {
    it.each([
      ['Android-shaped', androidShapedJwk(DEVICE_KEY_A, 'kid-android')],
      ['iOS-shaped', iosShapedJwk(DEVICE_KEY_A, 'kid-ios')],
    ])('answers 201 with the members and types the app parses for an %s key', async (_name, jwk) => {
      const res = await post(registrationBody(jwk))
      expect(res.status).toBe(201)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      const body = res.body as Registration
      expect(Object.keys(body).sort()).toEqual(Object.keys(APP_RESPONSE_SHAPE).sort())
      for (const [member, type] of Object.entries(APP_RESPONSE_SHAPE)) {
        expect(typeOf(body[member]), member).toBe(type)
      }
      expect(body.client_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    })

    it('answers the device policy, not what the request asked for', async () => {
      const body = await register(
        registrationBody(keyA, {
          redirect_uris: ['https://evil.example.test/'],
          grant_types: ['implicit'],
          scope: 'openid',
          application_type: 'web',
        })
      )
      expect(body).toMatchObject({
        client_name: 'Pixel 9',
        token_endpoint_auth_method: 'private_key_jwt',
        request_object_signing_alg: 'RS512',
        userinfo_signed_response_alg: 'RS512',
        userinfo_encrypted_response_alg: 'RSA1_5',
        userinfo_encrypted_response_enc: 'A256CBC-HS512',
        id_token_signed_response_alg: 'RS512',
        id_token_encrypted_response_alg: 'RSA1_5',
        id_token_encrypted_response_enc: 'A256CBC-HS512',
        token_endpoint_auth_signing_alg: 'RS512',
        default_max_age: 0,
        require_auth_time: true,
        default_acr_values: ['urn:oasis:names:tc:SAML:2.0:ac:classes:Smartcard'],
      })
      expect((body.scope as string).split(' ').sort()).toEqual([
        'address',
        'email',
        'offline_access',
        'openid',
        'profile',
      ])
      expect([...(body.grant_types as string[])].sort()).toEqual([
        'authorization_code',
        'refresh_token',
        'urn:ietf:params:oauth:grant-type:device_code',
      ])
      expect([...(body.response_types as string[])].sort()).toEqual(['code', 'device_code'])
      expect(body.redirect_uris).toEqual(['http://localhost:8080/cb'])
    })

    it.each([
      ['Android-shaped', keyA],
      ['iOS-shaped', iosKeyA],
    ])('echoes the %s JWK untouched, so the app finds its modulus', async (_name, jwk) => {
      const body = await register(registrationBody(jwk))
      expect(body.jwks.keys).toEqual([jwk])
      expect(normalizeModulus(body.jwks.keys[0]?.n ?? '')).toBe(normalizeModulus(jwk.n))
    })

    it('builds registration_client_uri and the token issuer from the request host', async () => {
      const res = await post(registrationBody(keyA), '10.0.2.2:3000')
      const body = res.body as Registration
      expect(body.registration_client_uri).toBe(`http://10.0.2.2:3000${registrationPath}/${body.client_id}`)
      const discovery = await request(server).get(DISCOVERY).set('Host', '10.0.2.2:3000')
      expect(decodeJwt(body.registration_access_token).iss).toBe((discovery.body as { issuer: string }).issuer)
    })

    it('counts client_id_issued_at and the token iat in seconds', async () => {
      const body = await register()
      const nowSeconds = Date.now() / 1000
      expect(Number.isInteger(body.client_id_issued_at)).toBe(true)
      expect(Math.abs(body.client_id_issued_at - nowSeconds)).toBeLessThan(10)
      const { iat } = decodeJwt(body.registration_access_token)
      expect(Number.isInteger(iat)).toBe(true)
      expect(Math.abs((iat ?? 0) - nowSeconds)).toBeLessThan(10)
    })

    it('gives every registration its own id and token', async () => {
      const first = await register()
      const second = await register()
      expect(first.client_id).not.toBe(second.client_id)
      expect(first.registration_access_token).not.toBe(second.registration_access_token)
    })

    it('gives each client its own policy arrays', async () => {
      const first = await register()
      const stored = app.get(ClientStore).get(first.client_id)
      ;(stored?.metadata.grant_types as string[]).push('stored-mutation')
      first.grant_types = ['returned-mutation']

      const second = await register()
      expect(second.grant_types).not.toContain('stored-mutation')
      expect(app.get(ClientStore).get(second.client_id)?.metadata.grant_types).not.toContain('stored-mutation')

      await request(server).post('/__fake/reset').expect(204)
      const afterReset = await register()
      expect(afterReset.grant_types).toEqual([
        'authorization_code',
        'refresh_token',
        'urn:ietf:params:oauth:grant-type:device_code',
      ])
    })

    it('stores the policy settings and the device_info as sent', async () => {
      const info = deviceInfo('attestation-1')
      const { client_id: clientId } = await register(registrationBody(keyA, { device_info: info }))
      const stored = app.get(ClientStore).get(clientId)
      expect(stored?.metadata).toMatchObject({
        device_info: info,
        client_name: 'Pixel 9',
        id_token_encrypted_response_alg: 'RSA1_5',
        id_token_encrypted_response_enc: 'A256CBC-HS512',
        userinfo_encrypted_response_alg: 'RSA1_5',
        userinfo_encrypted_response_enc: 'A256CBC-HS512',
        id_token_signed_response_alg: 'RS512',
      })
    })

    it('echoes several submitted keys in order', async () => {
      const registered = await register(registrationBody(keyA, { jwks: { keys: [keyA, keyB] } }))
      expect(registered.jwks.keys).toEqual([keyA, keyB])
      const read = (await get(registered.client_id, registered.registration_access_token)).body as Registration
      expect(read.jwks.keys).toEqual([keyA, keyB])
    })

    it('accepts an empty key list', async () => {
      const registered = await register(registrationBody(keyA, { jwks: { keys: [] } }))
      expect(registered.jwks.keys).toEqual([])
    })
  })

  describe('registration access token', () => {
    it('is an RS512 JWT under the published key whose aud is the client_id', async () => {
      const registered = await register()
      const jwks = (await request(server).get('/device/jwk')).body as { keys: Jwk[] }
      const { payload, protectedHeader } = await jwtVerify(
        registered.registration_access_token,
        createLocalJWKSet(jwks as never),
        { algorithms: ['RS512'] }
      )
      expect(protectedHeader).toMatchObject({ alg: 'RS512', kid: 'ias-fake-signing-1' })
      expect(typeof payload.aud).toBe('string')
      expect(payload.aud).toBe(registered.client_id)
      expect(clientIdOfToken(registered.registration_access_token)).toBe(registered.client_id)
      expect(payload.iss).toBe('http://localhost:3000/device/')
      expect(payload.jti).toBeTruthy()
      expect(payload).not.toHaveProperty('exp')
    })
  })

  describe('read', () => {
    it('answers 200 with the stored registration, and the app confirms the client_id', async () => {
      const registered = await register()
      const res = await get(registered.client_id, registered.registration_access_token)
      expect(res.status).toBe(200)
      const body = res.body as Registration
      expect(body.client_id).toBe(registered.client_id)
      expect(body.registration_access_token).toBe(registered.registration_access_token)
      expect(body.jwks.keys).toEqual([keyA])
      expect(body.client_name).toBe('Pixel 9')
    })
    it('never rotates the token', async () => {
      const registered = await register()
      const first = (await get(registered.client_id, registered.registration_access_token)).body as Registration
      const second = (await get(registered.client_id, registered.registration_access_token)).body as Registration
      expect(first.registration_access_token).toBe(registered.registration_access_token)
      expect(second.registration_access_token).toBe(registered.registration_access_token)
    })
  })

  describe('update', () => {
    it('updates the nickname, device_info and keys, newest key first', async () => {
      const registered = await register()
      const info = deviceInfo('attestation-2')
      const updated = await update(
        registered,
        registrationBody(keyB, {
          client_id: registered.client_id,
          scope: 'openid',
          client_name: 'Renamed',
          device_info: info,
        })
      )
      expect(updated.client_name).toBe('Renamed')
      expect(updated.jwks.keys).toEqual([keyB, keyA])
      expect(updated.scope).toBe('openid profile address offline_access email')
      expect(app.get(ClientStore).get(registered.client_id)?.metadata.device_info).toBe(info)

      const read = (await get(registered.client_id, updated.registration_access_token)).body as Registration
      expect(read.jwks.keys).toEqual([keyB, keyA])
      expect(read.client_name).toBe('Renamed')
    })

    it('rotates the token and revokes the old one', async () => {
      const registered = await register()
      const updated = await update(registered, registrationBody(keyB))
      expect(updated.registration_access_token).not.toBe(registered.registration_access_token)
      expect(clientIdOfToken(updated.registration_access_token)).toBe(registered.client_id)
      expect(updated.client_id_issued_at).toBe(registered.client_id_issued_at)

      expectCouldNotFindClient(
        await get(registered.client_id, registered.registration_access_token),
        registered.client_id
      )
      expect((await get(registered.client_id, updated.registration_access_token)).status).toBe(200)
    })

    it('keeps one key when the same key is sent again', async () => {
      const registered = await register()
      const updated = await update(registered, registrationBody(keyA, { client_name: 'Nickname only' }))
      expect(kids(updated)).toEqual(['kid-a'])
      expect(updated.client_name).toBe('Nickname only')
    })

    it('keeps the newest three full keys after four rotations', async () => {
      const distinct = [
        androidShapedJwk(DEVICE_KEY_A, 'k1'),
        androidShapedJwk(DEVICE_KEY_B, 'k2'),
        ...[3, 4].map((i) => ({
          ...androidShapedJwk(
            generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'jwk' }),
            `k${i}`
          ),
        })),
      ]
      expect(new Set(distinct.map((jwk) => jwk.n)).size).toBe(4)

      let current = await register(registrationBody(distinct[0]))
      for (const jwk of distinct.slice(1)) {
        current = await update(current, registrationBody(jwk))
      }
      const read = (await get(current.client_id, current.registration_access_token)).body as Registration
      expect(read.jwks.keys).toEqual([distinct[3], distinct[2], distinct[1]])
    })

    it('keeps the stored name and device_info when the body sends neither', async () => {
      const registered = await register()
      const stored = app.get(ClientStore).get(registered.client_id)?.metadata.device_info
      const updated = await update(registered, { jwks: { keys: [keyB] } })
      expect(updated.client_name).toBe('Pixel 9')
      expect(app.get(ClientStore).get(registered.client_id)?.metadata.device_info).toBe(stored)
    })

    it('uses the request host for the URI, and keeps the token from another host valid until rotation', async () => {
      const registered = await register()
      const read = (await get(registered.client_id, registered.registration_access_token, '10.0.2.2:3000'))
        .body as Registration
      expect(read.registration_client_uri).toBe(`http://10.0.2.2:3000${registrationPath}/${registered.client_id}`)
      expect(read.registration_access_token).toBe(registered.registration_access_token)

      const updated = await update(registered, registrationBody(keyB), '10.0.2.2:3000')
      expect(decodeJwt(updated.registration_access_token).iss).toBe('http://10.0.2.2:3000/device/')
      expect(decodeJwt(registered.registration_access_token).iss).toBe('http://localhost:3000/device/')
    })
  })

  describe('keys reach the crypto module', () => {
    const claims = { iss: 'http://localhost:3000/device/', aud: 'client', sub: 'user' }
    const privateA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
    const privateB = createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' })

    it('encrypts to the registered key, then to the newest key after an update', async () => {
      const crypto = app.get(CryptoService)
      const registered = await register(registrationBody(iosKeyA))

      const first = await crypto.signAndEncryptFor(registered.client_id, claims)
      expect(decodeJwt(decryptJwe(first, privateA).plaintext)).toMatchObject({ sub: 'user' })

      await update(registered, registrationBody(keyB))
      const second = await crypto.signAndEncryptFor(registered.client_id, claims)
      expect(decodeProtectedHeader(second)).toMatchObject({ kid: 'kid-b' })
      expect(decodeJwt(decryptJwe(second, privateB).plaintext)).toMatchObject({ sub: 'user' })
      expect(() => decryptJwe(second, privateA)).toThrow(JweDecryptError)
    })
  })

  describe('delete', () => {
    it('answers 204 with no body and removes the client', async () => {
      const registered = await register()
      const res = await del(registered.client_id, registered.registration_access_token)
      expect(res.status).toBe(204)
      expect(res.text).toBe('')
      expectCouldNotFindClient(
        await get(registered.client_id, registered.registration_access_token),
        registered.client_id
      )
    })

    it('leaves other clients and removes the deleted client device codes and refresh tokens', async () => {
      const doomed = await register()
      const other = await register()
      const deviceCodes = app.get(DeviceCodeStore)
      const tokens = app.get(TokenStore)
      for (const { client_id: clientId } of [doomed, other]) {
        deviceCodes.save({
          deviceCode: `dc-${clientId}`,
          userCode: `UC-${clientId}`,
          clientId,
          status: DeviceCodeStatus.Pending,
          expiresAt: new Date(Date.now() + 3_600_000),
        })
        tokens.save({
          refreshToken: `rt-${clientId}`,
          clientId,
          identityId: SEED_IDENTITIES[0].id,
          expiresAt: new Date(Date.now() + 3_600_000),
        })
      }

      await del(doomed.client_id, doomed.registration_access_token).expect(204)

      expect(deviceCodes.get(`dc-${doomed.client_id}`)).toBeUndefined()
      expect(tokens.get(`rt-${doomed.client_id}`)).toBeUndefined()
      expect(deviceCodes.get(`dc-${other.client_id}`)).toBeDefined()
      expect(tokens.get(`rt-${other.client_id}`)).toBeDefined()
      expect((await get(other.client_id, other.registration_access_token)).status).toBe(200)
    })
  })

  describe('Could not find client', () => {
    type Call = (clientId: string, token: string | undefined) => request.Test
    const calls: [string, Call][] = [
      ['GET', (id, token) => get(id, token)],
      ['PUT', (id, token) => put(id, token, registrationBody(keyB))],
      ['DELETE', (id, token) => del(id, token)],
    ]
    const credentials: [string, (a: Registration, b: Registration) => { id: string; token: string | undefined }][] = [
      ['an unknown client id', (a) => ({ id: 'unknown-client', token: a.registration_access_token })],
      ['another client token', (a, b) => ({ id: a.client_id, token: b.registration_access_token })],
      ['a wrong token', (a) => ({ id: a.client_id, token: `${a.registration_access_token}x` })],
      ['no Authorization header', (a) => ({ id: a.client_id, token: undefined })],
    ]

    it.each(calls.flatMap(([method, call]) => credentials.map(([name, pick]) => [method, name, call, pick] as const)))(
      '%s with %s answers 401 and leaves the client unchanged',
      async (_method, _name, call, pick) => {
        const a = await register()
        const b = await register(registrationBody(keyB, { client_name: 'Other' }))
        const { id, token } = pick(a, b)

        const res = await call(id, token)
        expectCouldNotFindClient(res, id)

        const after = (await get(a.client_id, a.registration_access_token)).body as Registration
        expect(after).toEqual(a)
      }
    )

    it.each(
      (['GET', 'PUT', 'DELETE'] as const).flatMap((method) =>
        (['Basic', 'Token'] as const).map((scheme) => [method, scheme] as const)
      )
    )('%s with the real token under the %s scheme answers 401 and changes nothing', async (method, scheme) => {
      const a = await register()
      const url = `${registrationPath}/${a.client_id}`
      const header = { Authorization: `${scheme} ${a.registration_access_token}` }
      const res =
        method === 'GET'
          ? await request(server).get(url).set(header)
          : method === 'PUT'
            ? await request(server).put(url).set(header).send(registrationBody(keyB))
            : await request(server).delete(url).set(header)
      expectCouldNotFindClient(res, a.client_id)

      const after = (await get(a.client_id, a.registration_access_token)).body as Registration
      expect(after).toEqual(a)
    })
  })

  describe('attestation and device_info', () => {
    it.each([
      ['an attestation that is junk', deviceInfo('not-an-attestation')],
      ['a device_info that is not a JWT', 'plain text'],
      ['a device_info that is not a string', { attestation: 1 }],
    ])('accepts a POST and a PUT with %s', async (_name, info) => {
      const registered = await register(registrationBody(keyA, { device_info: info }))
      await update(registered, registrationBody(keyB, { device_info: info }))
    })

    it('accepts a POST and a PUT with no device_info', async () => {
      const { device_info: _device, ...withoutInfo } = registrationBody(keyA)
      const registered = await register(withoutInfo)
      await update(registered, withoutInfo)
    })
  })

  describe('validation', () => {
    const malformed: [string, unknown][] = [
      ['no jwks', { client_name: 'x' }],
      ['jwks null', { jwks: null }],
      ['keys not an array', { jwks: { keys: {} } }],
      ['keys holding null', { jwks: { keys: [null] } }],
      ['keys holding an array', { jwks: { keys: [[]] } }],
      ['keys holding a number', { jwks: { keys: [1] } }],
    ]

    it.each(malformed)('refuses a POST with %s with 400 and stores nothing', async (_name, body) => {
      const res = await post(body)
      expect(res.status).toBe(400)
      expect((res.body as ErrorBody).error).toBe('invalid_client_metadata')
      expect(app.get(ClientStore).list()).toEqual([])
    })

    it.each(malformed)('refuses an authorised PUT with %s with 400 and changes nothing', async (_name, body) => {
      const registered = await register()
      const res = await put(registered.client_id, registered.registration_access_token, body)
      expect(res.status).toBe(400)
      expect((res.body as ErrorBody).error).toBe('invalid_client_metadata')
      const after = (await get(registered.client_id, registered.registration_access_token)).body as Registration
      expect(after).toEqual(registered)
    })

    it('checks the token before the body', async () => {
      const registered = await register()
      const bad = await put(registered.client_id, 'wrong', { jwks: null })
      expect(bad.status).toBe(401)
      const good = await put(registered.client_id, registered.registration_access_token, { jwks: null })
      expect(good.status).toBe(400)
    })
  })

  describe('scenarios and the request log', () => {
    it('faults one client route without touching another client', async () => {
      const a = await register()
      const b = await register()
      await request(server)
        .put('/__fake/scenarios')
        .send({
          route: 'register_read',
          client_id: a.client_id,
          fault: { status: 503, body: { error: 'temporarily_unavailable' } },
          lifetime: 'once',
        })
        .expect(200)

      expect((await get(b.client_id, b.registration_access_token)).status).toBe(200)
      expect((await get(a.client_id, a.registration_access_token)).status).toBe(503)
      expect((await get(a.client_id, a.registration_access_token)).status).toBe(200)
    })

    it('answers a faulted POST without registering anyone', async () => {
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'register', global: true, fault: { status: 500 }, lifetime: 'once' })
        .expect(200)
      expect((await post(registrationBody(keyA))).status).toBe(500)
      expect(app.get(ClientStore).list()).toEqual([])
    })

    it('logs each call under its client, and a call made with a rotated-out token as unattributed', async () => {
      const a = await register()
      const updated = await update(a, { client_id: a.client_id, ...registrationBody(keyB) })
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'register_read', client_id: a.client_id, fault: { status: 503 }, lifetime: 'once' })
        .expect(200)

      expect((await get(a.client_id, a.registration_access_token)).status).toBe(401)
      expect((await get(a.client_id, updated.registration_access_token)).status).toBe(503)
      await del(a.client_id, updated.registration_access_token)

      const log = (await request(server).get(`/__fake/requests?client_id=${a.client_id}`)).body as LogBody
      expect(log.requests.map(({ route, status }) => [route, status])).toEqual([
        ['register_delete', 204],
        ['register_read', 503],
        ['register_update', 200],
      ])
      const unattributed = (await request(server).get('/__fake/requests?unattributed=true')).body as LogBody
      expect(unattributed.requests).toContainEqual(expect.objectContaining({ route: 'register_read', status: 401 }))
    })
  })
})
