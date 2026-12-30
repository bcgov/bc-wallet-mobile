import { createPrivateKey } from 'node:crypto'

import { Test } from '@nestjs/testing'
import type { JWTPayload } from 'jose'
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from 'jose'
import { defer, lastValueFrom, of } from 'rxjs'

import { decryptJwe, JweDecryptError, JweTagMismatchError } from '../../../../test/crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from '../../../../test/crypto/device-keys.js'
import { ClientStore } from '../../../common/store/client.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { CryptoModule } from '../crypto.module.js'
import type { CryptoFaultDto } from '../dto/crypto-fault.dto.js'
import { rogueJwksKey, rogueSignerKey } from '../keys/rogue-keys.js'
import { CryptoFaultService } from './crypto-fault.service.js'
import { CryptoService } from './crypto.service.js'

const privateA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const CLIENT = 'client-1'
const DEVICE_KID = 'rsa1'
const CLAIMS = { iss: 'http://x/device/', sub: CLIENT, aud: CLIENT, iat: 1_700_000_000, exp: 4_000_000_000, jti: 'j-1' }
const PAST = 1_000_000_000

const b64urlJson = (segment: string | undefined): unknown =>
  JSON.parse(Buffer.from(segment ?? '', 'base64url').toString('utf8'))

// Copies the app's decodeBase64Loose, normalizeModulus, modulusInSet and confirmModulusRegistered
// (utils/jwk-modulus.ts).
const decodeBase64Loose = (value?: string): Uint8Array | null => {
  if (!value) return null
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return null
  const remainder = base64.length % 4
  if (remainder === 1) return null
  const padded = remainder === 0 ? base64 : base64 + '='.repeat(4 - remainder)
  const bytes = Buffer.from(padded, 'base64')
  return bytes.length === 0 ? null : bytes
}
const normalizeModulus = (n?: string): string | null => {
  const bytes = decodeBase64Loose(n)
  if (!bytes || bytes.length === 0) return null
  let start = 0
  while (start < bytes.length - 1 && bytes[start] === 0x00) start++
  return Buffer.from(bytes.subarray(start))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}
const modulusInSet = (n: string | undefined, set: (string | undefined)[]): boolean => {
  const normalized = normalizeModulus(n)
  return normalized !== null && set.some((candidate) => normalizeModulus(candidate) === normalized)
}
const confirmModulusRegistered = (
  sentN: string | undefined,
  serverNs: (string | undefined)[]
): 'confirmed' | 'mismatch' | 'unknown' => {
  const sentModulus = normalizeModulus(sentN)
  const hasDecodableServerModulus = serverNs.some((candidate) => normalizeModulus(candidate) !== null)
  if (!sentModulus || !hasDecodableServerModulus) return 'unknown'
  return modulusInSet(sentN, serverNs) ? 'confirmed' : 'mismatch'
}

describe('CryptoFaultService', () => {
  let service: CryptoService
  let faults: CryptoFaultService
  let clients: ClientStore
  let published: Awaited<ReturnType<typeof importJWK>>

  const register = (keys: Record<string, unknown>[]) =>
    clients.save({
      clientId: CLIENT,
      registrationAccessToken: 'unused',
      metadata: {},
      jwks: { keys },
      createdAt: new Date(),
    })

  const under = <T>(fault: CryptoFaultDto, run: () => Promise<T>): Promise<T> =>
    lastValueFrom(faults.around(fault, () => defer(run))) as Promise<T>

  const encryptedUnder = (fault: CryptoFaultDto, claims: JWTPayload = CLAIMS) =>
    under(fault, () => service.signAndEncryptFor(CLIENT, claims))

  const verifyPublished = (jws: string) =>
    jwtVerify(jws, published, { algorithms: ['RS512'], currentDate: new Date(0) })

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [StoreModule, CryptoModule] }).compile()
    service = moduleRef.get(CryptoService)
    faults = moduleRef.get(CryptoFaultService)
    clients = moduleRef.get(ClientStore)
    published = await importJWK(service.jwks().keys[0] ?? {}, 'RS512')
    register([androidShapedJwk(DEVICE_KEY_A, DEVICE_KID)])
  })

  // Flipping the same bit back pins which segment the fault corrupted: any other tampering still fails.
  const withFirstBitFlipped = (jwe: string, segment: number): string => {
    const segments = jwe.split('.')
    const bytes = Buffer.from(segments[segment] ?? '', 'base64url')
    bytes[0] ^= 0x01
    segments[segment] = bytes.toString('base64url')
    return segments.join('.')
  }
  const TAG = 4
  const CIPHERTEXT = 3

  describe('jwe_bad_tag', () => {
    it('breaks only the authentication tag', async () => {
      const jwe = await encryptedUnder({ kind: 'jwe_bad_tag' })

      expect(() => decryptJwe(jwe, privateA)).toThrow(JweTagMismatchError)
      const { plaintext } = decryptJwe(withFirstBitFlipped(jwe, TAG), privateA)
      expect((await verifyPublished(plaintext)).payload).toEqual(CLAIMS)
    })
  })

  describe('jwe_bad_ciphertext', () => {
    it('breaks only the first ciphertext byte, which fails the tag', async () => {
      const jwe = await encryptedUnder({ kind: 'jwe_bad_ciphertext' })

      expect(() => decryptJwe(jwe, privateA)).toThrow(JweTagMismatchError)
      const { plaintext } = decryptJwe(withFirstBitFlipped(jwe, CIPHERTEXT), privateA)
      expect((await verifyPublished(plaintext)).payload).toEqual(CLAIMS)
    })
  })

  describe('jwe_wrong_key', () => {
    it('encrypts to a key the device never held and keeps the device kid', async () => {
      const jwe = await encryptedUnder({ kind: 'jwe_wrong_key' })

      expect(() => decryptJwe(jwe, privateA)).toThrow(JweDecryptError)
      const { header, plaintext } = decryptJwe(jwe, rogueJwksKey().privateKey)
      expect(header.kid).toBe(DEVICE_KID)
      expect((await verifyPublished(plaintext)).payload).toEqual(CLAIMS)
    })
  })

  describe('jwe_wrong_kid', () => {
    it('advertises a kid the client never registered and still opens with the device key', async () => {
      const { header, plaintext } = decryptJwe(await encryptedUnder({ kind: 'jwe_wrong_kid' }), privateA)

      expect(header).toEqual({ alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT', kid: 'ias-fake-unknown-kid' })
      expect((await verifyPublished(plaintext)).payload).toEqual(CLAIMS)
    })

    it('picks a kid outside the registered ones when the first choice is registered', async () => {
      register([androidShapedJwk(DEVICE_KEY_A, DEVICE_KID), androidShapedJwk(DEVICE_KEY_B, 'ias-fake-unknown-kid')])

      const { header } = decryptJwe(await encryptedUnder({ kind: 'jwe_wrong_kid' }), privateA)

      expect(header.kid).toBe('ias-fake-unknown-kid-2')
    })

    it('keeps going past a registered -2', async () => {
      register([
        androidShapedJwk(DEVICE_KEY_A, 'ias-fake-unknown-kid'),
        androidShapedJwk(DEVICE_KEY_B, 'ias-fake-unknown-kid-2'),
      ])

      const jwe = await encryptedUnder({ kind: 'jwe_wrong_kid' })

      expect(decryptJwe(jwe, privateA).header.kid).toBe('ias-fake-unknown-kid-3')
    })
  })

  describe('jwe_plain_jws', () => {
    it('sends the signed token with no encryption', async () => {
      const jws = await encryptedUnder({ kind: 'jwe_plain_jws' })

      expect(jws.split('.')).toHaveLength(3)
      const verified = await verifyPublished(jws)
      expect(verified.protectedHeader).toEqual({ kid: 'ias-fake-signing-1', alg: 'RS512' })
      expect(verified.payload).toEqual(CLAIMS)
    })
  })

  describe('jws_wrong_key', () => {
    it('signs the inner token with a key that is not published', async () => {
      const { plaintext, header } = decryptJwe(await encryptedUnder({ kind: 'jws_wrong_key' }), privateA)

      expect(header.kid).toBe(DEVICE_KID)
      expect(decodeProtectedHeader(plaintext)).toEqual({ kid: 'ias-fake-rogue-signer', alg: 'RS512' })
      await expect(verifyPublished(plaintext)).rejects.toThrow()
      const verified = await jwtVerify(plaintext, rogueSignerKey().publicKey, {
        algorithms: ['RS512'],
        currentDate: new Date(0),
      })
      expect(verified.payload).toEqual(CLAIMS)
    })

    it('stays unverifiable by either key of a faulted JWKS', async () => {
      const { keys } = (await lastValueFrom(
        faults.around({ kind: 'jwks_other_key' }, () => of(service.jwks()))
      )) as ReturnType<CryptoService['jwks']>
      const { plaintext } = decryptJwe(await encryptedUnder({ kind: 'jws_wrong_key' }), privateA)
      const signer = rogueSignerKey().publicKey.export({ format: 'jwk' })

      for (const key of keys) {
        expect(key.n).not.toBe(signer.n)
        await expect(
          jwtVerify(plaintext, await importJWK(key, 'RS512'), { algorithms: ['RS512'], currentDate: new Date(0) })
        ).rejects.toThrow()
      }
    })
  })

  describe('jws_alg_none', () => {
    it('encrypts an unsecured JWT with an empty signature and the claims intact', async () => {
      const { plaintext } = decryptJwe(await encryptedUnder({ kind: 'jws_alg_none' }), privateA)

      const [header, payload, signature] = plaintext.split('.')
      expect(b64urlJson(header)).toEqual({ alg: 'none' })
      expect(signature).toBe('')
      expect(decodeJwt(plaintext)).toEqual(CLAIMS)
      expect(b64urlJson(payload)).toEqual(CLAIMS)
    })
  })

  describe('jwe_unsigned_claims', () => {
    it('encrypts the claims JSON without a kid claim and keeps the usual JWE header', async () => {
      const jwe = await encryptedUnder({ kind: 'jwe_unsigned_claims' }, { ...CLAIMS, kid: 'ias-fake-signing-1' })

      const { header, plaintext } = decryptJwe(jwe, privateA)
      expect(header).toEqual({ alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT', kid: DEVICE_KID })
      expect(JSON.parse(plaintext)).toEqual(CLAIMS)
    })
  })

  describe('claims', () => {
    const decrypted = async (fault: CryptoFaultDto) =>
      decodeJwt(decryptJwe(await encryptedUnder(fault), privateA).plaintext)

    it.each([
      ['an expired exp', { exp: PAST }],
      ['a wrong aud', { aud: 'someone-else' }],
      ['a wrong iss', { iss: 'https://elsewhere.example/' }],
    ])('overwrites %s on the encrypted token', async (_name, set) => {
      expect(await decrypted({ kind: 'claims', set })).toEqual({ ...CLAIMS, ...set })
    })

    it.each([
      ['an expired exp', { exp: PAST }],
      ['a wrong aud', { aud: 'someone-else' }],
      ['a wrong iss', { iss: 'https://elsewhere.example/' }],
    ])('overwrites %s on the signed token for target signed', async (_name, set) => {
      const fault: CryptoFaultDto = { kind: 'claims', target: 'signed', set }

      expect(decodeJwt(await under(fault, () => service.sign(CLAIMS)))).toEqual({ ...CLAIMS, ...set })
    })

    it('removes iss from the signed token for target signed, and leaves a signature that verifies', async () => {
      const jws = await under({ kind: 'claims', target: 'signed', remove: ['iss'] }, () => service.sign(CLAIMS))

      const { iss: _iss, ...rest } = CLAIMS
      expect((await verifyPublished(jws)).payload).toEqual(rest)
    })

    it('removes claims from the encrypted token', async () => {
      const { exp: _exp, aud: _aud, ...rest } = CLAIMS

      expect(await decrypted({ kind: 'claims', remove: ['exp', 'aud'] })).toEqual(rest)
    })

    it('leaves the other claims alone when a removed claim is absent', async () => {
      expect(await decrypted({ kind: 'claims', remove: ['nbf'] })).toEqual(CLAIMS)
    })

    it('signs the edited claims with the published key', async () => {
      const jws = decryptJwe(await encryptedUnder({ kind: 'claims', set: { aud: 'x' } }), privateA).plaintext

      expect((await verifyPublished(jws)).protectedHeader).toEqual({ kid: 'ias-fake-signing-1', alg: 'RS512' })
    })

    it('edits the signed token and leaves the encrypted one alone for target signed', async () => {
      const fault: CryptoFaultDto = { kind: 'claims', target: 'signed', set: { exp: PAST }, remove: ['aud'] }

      const { aud: _aud, ...rest } = CLAIMS
      expect(decodeJwt(await under(fault, () => service.sign(CLAIMS)))).toEqual({ ...rest, exp: PAST })
      expect(await decrypted(fault)).toEqual(CLAIMS)
    })

    it('leaves a token signed outside the fault hooks unedited and verifiable', async () => {
      const fault: CryptoFaultDto = { kind: 'claims', target: 'signed', set: { exp: PAST }, remove: ['aud'] }
      const jws = await under(fault, () => service.signUnfaulted(CLAIMS))

      expect(decodeProtectedHeader(jws).alg).toBe('RS512')
      expect((await jwtVerify(jws, published)).payload).toEqual(CLAIMS)
    })

    it('leaves the signed token alone for target encrypted', async () => {
      const fault: CryptoFaultDto = { kind: 'claims', set: { exp: PAST } }

      expect(decodeJwt(await under(fault, () => service.sign(CLAIMS)))).toEqual(CLAIMS)
    })

    describe('exp_in', () => {
      const decryptedClaims = async (fault: CryptoFaultDto, claims: JWTPayload = CLAIMS) =>
        decodeJwt(decryptJwe(await encryptedUnder(fault, claims), privateA).plaintext)

      it('sets exp from iat on the signed token, which verifies, and leaves the encrypted one alone', async () => {
        const fault: CryptoFaultDto = { kind: 'claims', target: 'signed', exp_in: 120 }

        const jws = await under(fault, () => service.sign(CLAIMS))

        expect((await verifyPublished(jws)).payload).toEqual({ ...CLAIMS, exp: CLAIMS.iat + 120 })
        expect(await decrypted(fault)).toEqual(CLAIMS)
      })

      it('sets exp from iat on the encrypted token and leaves the signed one alone', async () => {
        const fault: CryptoFaultDto = { kind: 'claims', target: 'encrypted', exp_in: 120 }

        expect(await decrypted(fault)).toEqual({ ...CLAIMS, exp: CLAIMS.iat + 120 })
        expect(decodeJwt(await under(fault, () => service.sign(CLAIMS)))).toEqual(CLAIMS)
      })

      it('adds exp to a token minted without one', async () => {
        const { exp: _exp, ...noExp } = CLAIMS

        expect(await decryptedClaims({ kind: 'claims', exp_in: 120 }, noExp)).toEqual({
          ...noExp,
          exp: CLAIMS.iat + 120,
        })
      })

      it('reads iat after set', async () => {
        const claims = await decrypted({ kind: 'claims', set: { iat: 1_800_000_000 }, exp_in: 120 })

        expect(claims).toMatchObject({ iat: 1_800_000_000, exp: 1_800_000_120 })
      })

      it('reads iat before remove, so the token leaves with exp and no iat', async () => {
        const { iat: _iat, ...rest } = CLAIMS

        expect(await decrypted({ kind: 'claims', remove: ['iat'], exp_in: 120 })).toEqual({
          ...rest,
          exp: CLAIMS.iat + 120,
        })
      })

      it('is exact at the limits', async () => {
        const longest = await decrypted({ kind: 'claims', exp_in: 315_360_000 })
        const latest = await decrypted({
          kind: 'claims',
          set: { iat: Number.MAX_SAFE_INTEGER - 120 },
          exp_in: 120,
        })

        expect((longest.exp ?? 0) - (longest.iat ?? 0)).toBe(315_360_000)
        expect(latest.exp).toBe(Number.MAX_SAFE_INTEGER)
      })

      it('keeps exp on claims that carry no iat', async () => {
        const { iat: _iat, ...noIat } = CLAIMS

        expect(await decryptedClaims({ kind: 'claims', exp_in: 120 }, noIat)).toEqual(noIat)
      })
    })
  })

  describe('jwks_other_key', () => {
    it('leads the JWKS with rogue key A in the published shape, then the published key', async () => {
      const { keys } = (await lastValueFrom(
        faults.around({ kind: 'jwks_other_key' }, () => of(service.jwks()))
      )) as ReturnType<CryptoService['jwks']>

      expect(keys).toHaveLength(2)
      expect(Object.keys(keys[0] ?? {}).sort()).toEqual(['alg', 'e', 'kid', 'kty', 'n'])
      expect(keys[0]).toMatchObject({ kty: 'RSA', kid: 'ias-fake-rogue-jwks', alg: 'RS512' })
      expect(keys[0]?.n).toBe(rogueJwksKey().publicKey.export({ format: 'jwk' }).n)
      expect(keys[1]).toEqual(service.jwks().keys[0])
    })
  })

  describe('registration_other_modulus', () => {
    it('echoes another modulus the app would not confirm, in new objects', async () => {
      const sent = androidShapedJwk(DEVICE_KEY_A, DEVICE_KID)
      register([sent])
      const stored = clients.get(CLIENT)?.jwks as { keys: Record<string, string>[] }

      const body = (await lastValueFrom(
        faults.around({ kind: 'registration_other_modulus' }, () => of({ client_id: CLIENT, jwks: stored }))
      )) as { client_id: string; jwks: typeof stored }

      const echoed = body.jwks.keys.map((key) => key.n ?? '')
      expect(echoed.every((n) => normalizeModulus(n) !== null)).toBe(true)
      const rogueN = rogueJwksKey().publicKey.export({ format: 'jwk' }).n
      expect(echoed).toEqual([rogueN])
      expect(echoed).not.toContain(rogueSignerKey().publicKey.export({ format: 'jwk' }).n)
      expect(confirmModulusRegistered(sent.n, echoed)).toBe('mismatch')
      expect(confirmModulusRegistered(sent.n, [sent.n])).toBe('confirmed')
      expect(body.jwks.keys[0]).toMatchObject({ kid: DEVICE_KID, e: sent.e })
      expect(body.jwks).not.toBe(stored)
      expect(clients.get(CLIENT)?.jwks.keys[0]?.n).toBe(sent.n)
      expect(stored.keys[0]?.n).toBe(sent.n)
    })
  })

  describe('with no fault, or another kind', () => {
    it('signs and encrypts as usual', async () => {
      const { plaintext } = decryptJwe(await service.signAndEncryptFor(CLIENT, CLAIMS), privateA)

      expect((await verifyPublished(plaintext)).payload).toEqual(CLAIMS)
    })

    it('leaves a jwks response alone under a fault for another response', async () => {
      const jwks = service.jwks()

      expect(await lastValueFrom(faults.around({ kind: 'jwe_bad_tag' }, () => of(jwks)))).toBe(jwks)
    })

    it('does not share a fault between concurrent calls', async () => {
      const [faulted, clean] = await Promise.all([
        encryptedUnder({ kind: 'jwe_bad_tag' }),
        service.signAndEncryptFor(CLIENT, CLAIMS),
      ])

      expect(() => decryptJwe(faulted, privateA)).toThrow(JweTagMismatchError)
      expect(decryptJwe(clean, privateA).plaintext.split('.')).toHaveLength(3)
      expect(decryptJwe(await service.signAndEncryptFor(CLIENT, CLAIMS), privateA).header.kid).toBe(DEVICE_KID)
    })
  })
})
