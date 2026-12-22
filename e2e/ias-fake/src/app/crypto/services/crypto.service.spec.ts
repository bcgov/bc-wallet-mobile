import { createPrivateKey } from 'node:crypto'

import { Reflector } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { calculateJwkThumbprint, decodeProtectedHeader, generateKeyPair, importJWK, jwtVerify, SignJWT } from 'jose'

import { decryptJwe, JweDecryptError } from '../../../../test/crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B, iosShapedJwk } from '../../../../test/crypto/device-keys.js'
import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { ClientStore } from '../../../common/store/client.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { CryptoController } from '../controllers/crypto.controller.js'
import { CryptoModule } from '../crypto.module.js'
import { SIGNING_KEY_ID } from '../keys/signing-key.js'
import { CryptoService } from './crypto.service.js'

const SIGNING_THUMBPRINT = 'HK3VEqa9ia0QMgcxNP9vvbhoe2NmDNo65s9tjW7tqJ0'
const privateA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const privateB = createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' })
const JWE_HEADER = { alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT' }

const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const unverifiableJwt = (payload: unknown, signature = 'c2ln') =>
  `${b64url({ alg: 'none' })}.${b64url(payload)}.${signature}`

describe('CryptoService', () => {
  let service: CryptoService
  let clients: ClientStore

  const register = (clientId: string, keys: Record<string, unknown>[]) =>
    clients.save({ clientId, registrationAccessToken: 'unused', metadata: {}, jwks: { keys }, createdAt: new Date() })

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [StoreModule, CryptoModule] }).compile()
    service = moduleRef.get(CryptoService)
    clients = moduleRef.get(ClientStore)
  })

  describe('jwks', () => {
    it('publishes one public RS512 key with a stable kid and thumbprint', async () => {
      const { keys } = service.jwks()

      expect(keys).toHaveLength(1)
      const key = keys[0] as unknown as Record<string, unknown>
      expect(Object.keys(key).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n'])
      expect(key.kid).toBe('ias-fake-signing-1')
      expect(key.alg).toBe('RS512')
      expect(await calculateJwkThumbprint({ kty: 'RSA', n: keys[0]?.n ?? '', e: keys[0]?.e ?? '' })).toBe(
        SIGNING_THUMBPRINT
      )
    })
  })

  describe('sign', () => {
    it('produces an RS512 JWS that verifies against the published key, with only the given claims', async () => {
      const claims = { iss: 'http://x/device/', sub: 'abc', aud: 'client', iat: 1_700_000_000, exp: 1_700_000_900 }

      const jws = await service.sign(claims)

      const verified = await jwtVerify(jws, await importJWK(service.jwks().keys[0] ?? {}, 'RS512'), {
        algorithms: ['RS512'],
        currentDate: new Date(1_700_000_100 * 1000),
      })
      expect(verified.protectedHeader).toEqual({ kid: SIGNING_KEY_ID, alg: 'RS512' })
      expect(verified.payload).toEqual(claims)
    })
  })

  describe('signAndEncryptFor', () => {
    it.each([
      ['android', androidShapedJwk(DEVICE_KEY_A, 'rsa1')],
      ['ios', iosShapedJwk(DEVICE_KEY_A, 'rsa1')],
    ])(
      'signs then encrypts to a %s-shaped registered key, and the device can decrypt and verify',
      async (_platform, deviceJwk) => {
        register('client-1', [deviceJwk])
        const claims = { sub: 'user', purpose: 'test' }

        const jwe = await service.signAndEncryptFor('client-1', claims)

        const { header, plaintext } = decryptJwe(jwe, privateA)
        expect(header).toEqual({ ...JWE_HEADER, kid: 'rsa1' })
        expect(plaintext.split('.')).toHaveLength(3)
        const verified = await jwtVerify(plaintext, await importJWK(service.jwks().keys[0] ?? {}, 'RS512'), {
          algorithms: ['RS512'],
        })
        expect(verified.payload).toEqual(claims)
        expect(decodeProtectedHeader(plaintext)).toEqual({ kid: SIGNING_KEY_ID, alg: 'RS512' })
      }
    )

    it.each([
      ['A then B', DEVICE_KEY_A, privateA, DEVICE_KEY_B, privateB],
      ['B then A', DEVICE_KEY_B, privateB, DEVICE_KEY_A, privateA],
    ])('encrypts to keys[0] only (%s)', async (_order, firstKey, firstPrivate, secondKey, secondPrivate) => {
      register('client-1', [androidShapedJwk(firstKey, 'first'), androidShapedJwk(secondKey, 'second')])

      const jwe = await service.signAndEncryptFor('client-1', { sub: 'user' })

      expect(decryptJwe(jwe, firstPrivate).header.kid).toBe('first')
      expect(() => decryptJwe(jwe, secondPrivate)).toThrow(JweDecryptError)
    })

    it('keeps clients apart: each JWE advertises its client kid and opens only with its own key', async () => {
      register('client-1', [androidShapedJwk(DEVICE_KEY_A, 'rsa1')])
      register('client-2', [androidShapedJwk(DEVICE_KEY_B, 'device-b')])

      const one = await service.signAndEncryptFor('client-1', { sub: 'one' })
      const two = await service.signAndEncryptFor('client-2', { sub: 'two' })

      expect(decryptJwe(one, privateA).header.kid).toBe('rsa1')
      expect(decryptJwe(two, privateB).header.kid).toBe('device-b')
      expect(() => decryptJwe(one, privateB)).toThrow(JweDecryptError)
      expect(() => decryptJwe(two, privateA)).toThrow(JweDecryptError)
    })

    const valid = androidShapedJwk(DEVICE_KEY_B, 'second')
    const good = androidShapedJwk(DEVICE_KEY_A, 'rsa1')
    it.each([
      ['no kid', { ...good, kid: undefined }],
      ['an empty kid', { ...good, kid: '' }],
      ['a numeric n', { ...good, n: 5 }],
      ['an empty e', { ...good, e: '' }],
      ['an unusable n', { ...good, n: '!!!' }],
      ['a too-short n', { ...good, n: 'AQAB' }],
      ['an unusable e', { ...good, e: '!!!' }],
      ['an even e', { ...good, e: Buffer.from([2]).toString('base64url') }],
      ['an e below 3', { ...good, e: Buffer.from([1]).toString('base64url') }],
    ])('rejects a first key with %s even when keys[1] is valid', async (_case, first) => {
      register('client-1', [first, valid])

      await expect(service.signAndEncryptFor('client-1', { sub: 'user' })).rejects.toThrow(/Client client-1/)
    })

    it.each([
      ['an unknown client', undefined],
      ['an empty key set', []],
    ])('rejects %s with a client-specific error', async (_case, keys) => {
      if (keys) register('client-1', keys)

      await expect(service.signAndEncryptFor('client-1', { sub: 'user' })).rejects.toThrow(
        'Client client-1 has no registered key to encrypt to'
      )
    })
  })

  describe('decodeClientAssertion', () => {
    it.each([
      ['issuer takes precedence over subject', { iss: 'a', sub: 'b', code: '123' }, { clientId: 'a', code: '123' }],
      ['subject is the fallback when iss is absent', { sub: 'b' }, { clientId: 'b' }],
      ['subject is the fallback when iss is empty', { iss: '', sub: 'b' }, { clientId: 'b' }],
      ['subject is the fallback when iss is not a string', { iss: 7, sub: 'b' }, { clientId: 'b' }],
    ])('%s', (_case, claims, expected) => {
      expect(service.decodeClientAssertion(unverifiableJwt(claims))).toStrictEqual(expected)
    })

    it.each([
      ['a missing code', { iss: 'a' }],
      ['a non-string code', { iss: 'a', code: 5 }],
    ])('leaves code off for %s', (_case, claims) => {
      expect(service.decodeClientAssertion(unverifiableJwt(claims))).not.toHaveProperty('code')
    })

    it.each([
      ['non-string iss and sub', { iss: 7, sub: ['x'] }],
      ['empty iss and sub', { iss: '', sub: '' }],
      ['neither iss nor sub', { code: '1' }],
    ])('returns undefined for %s', (_case, claims) => {
      expect(service.decodeClientAssertion(unverifiableJwt(claims))).toBeUndefined()
    })

    it('decodes an expired token with the wrong audience signed by an unrelated key', async () => {
      const { privateKey } = await generateKeyPair('ES256')
      const jwt = await new SignJWT({ iss: 'client-9', code: 'c' })
        .setProtectedHeader({ alg: 'ES256' })
        .setAudience('https://elsewhere.example')
        .setIssuedAt(1)
        .setExpirationTime(2)
        .sign(privateKey)

      expect(service.decodeClientAssertion(jwt)).toStrictEqual({ clientId: 'client-9', code: 'c' })
    })

    it('decodes a token with an empty signature segment', () => {
      expect(service.decodeClientAssertion(unverifiableJwt({ iss: 'a' }, ''))).toStrictEqual({ clientId: 'a' })
    })

    it.each([
      ['garbage', 'garbage'],
      ['five segments', 'a.b.c.d.e'],
      ['a payload that is not a JSON object', `${b64url({ alg: 'none' })}.${b64url('text')}.c2ln`],
    ])('returns undefined for %s', (_case, assertion) => {
      expect(service.decodeClientAssertion(assertion)).toBeUndefined()
    })
  })

  it('tags the JWKS handler with the jwks route name', () => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- the handler is only read for its metadata, never called
    expect(new Reflector().get(RouteName, CryptoController.prototype.jwks)).toBe(IasRoute.Jwks)
  })
})

describe('fixtures', () => {
  it('uses an iOS-shaped modulus that carries +, / and = and a leading zero byte', () => {
    const { n } = iosShapedJwk(DEVICE_KEY_A, 'rsa1')

    expect(n).toContain('+')
    expect(n).toContain('/')
    expect(n.endsWith('=')).toBe(true)
    expect(Buffer.from(n, 'base64')[0]).toBe(0)
  })
})
