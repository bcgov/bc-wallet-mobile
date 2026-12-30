import type { KeyObject } from 'node:crypto'
import { createPrivateKey, generateKeyPairSync } from 'node:crypto'

import { Test } from '@nestjs/testing'

import { decryptJwe } from '../../../../test/crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from '../../../../test/crypto/device-keys.js'
import { ClientStore } from '../../../common/store/client.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { CryptoModule } from '../crypto.module.js'
import { CryptoFaultService } from './crypto-fault.service.js'
import { CryptoService } from './crypto.service.js'

const good = androidShapedJwk(DEVICE_KEY_A, 'rsa1')
const second = androidShapedJwk(DEVICE_KEY_B, 'second')
const base64url = (...bytes: number[]) => Buffer.from(bytes).toString('base64url')

const SELECTION_ERROR = 'Client client-1: keys[0] needs non-empty string kid, n and e'
const UNUSABLE_KEY_ERROR = 'Client client-1: keys[0] (kid rsa1) is not a usable RSA key'
const TOO_SMALL = 'modulus is too small to wrap a 64-byte key'

const thrownBy = (fn: () => unknown): Error => {
  try {
    fn()
  } catch (error) {
    if (error instanceof Error) return error
  }
  throw new Error('expected the call to throw an Error')
}

describe('CryptoService.encryptFor errors', () => {
  let service: CryptoService
  let clients: ClientStore
  let faults: CryptoFaultService

  const register = (keys: Record<string, unknown>[]) =>
    clients.save({
      clientId: 'client-1',
      registrationAccessToken: 'unused',
      metadata: {},
      jwks: { keys },
      createdAt: new Date(),
    })
  const encrypt = () => service.encryptFor('client-1', 'a.b.c')
  const rejectionOf = (first: Record<string, unknown>) => {
    register([first, second])
    return thrownBy(encrypt)
  }

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [StoreModule, CryptoModule] }).compile()
    service = moduleRef.get(CryptoService)
    clients = moduleRef.get(ClientStore)
    faults = moduleRef.get(CryptoFaultService)
  })

  describe('key selection', () => {
    it('rejects a client that was never registered', () => {
      const error = thrownBy(encrypt)

      expect(error.message).toBe('Client client-1 has no registered key to encrypt to')
      expect(error.cause).toBeUndefined()
    })

    it('rejects a client with an empty key set', () => {
      register([])

      const error = thrownBy(encrypt)

      expect(error.message).toBe('Client client-1 has no registered key to encrypt to')
      expect(error.cause).toBeUndefined()
    })

    it.each([
      ['an undefined kid', { ...good, kid: undefined }],
      ['an empty kid', { ...good, kid: '' }],
      ['a numeric kid', { ...good, kid: 7 }],
      ['a numeric n', { ...good, n: 5 }],
      ['an empty n', { ...good, n: '' }],
      ['an empty e', { ...good, e: '' }],
      ['a numeric e', { ...good, e: 65537 }],
    ])('rejects a first key with %s without a cause', (_case, first) => {
      const error = rejectionOf(first)

      expect(error.message).toBe(SELECTION_ERROR)
      expect(error.cause).toBeUndefined()
    })
  })

  describe('key import', () => {
    it.each([
      ['an exponent that is not base64', { ...good, e: '!!!' }, 'exponent is not base64'],
      ['an even exponent of 2', { ...good, e: base64url(2) }, 'exponent must be odd and at least 3'],
      ['an even exponent of 4', { ...good, e: base64url(4) }, 'exponent must be odd and at least 3'],
      ['an exponent of 1', { ...good, e: base64url(1) }, 'exponent must be odd and at least 3'],
      ['an exponent of 0', { ...good, e: 'AA' }, 'exponent must be odd and at least 3'],
      ['a modulus that is not base64', { ...good, n: '!!!' }, TOO_SMALL],
      ['a one-byte modulus', { ...good, n: base64url(1) }, TOO_SMALL],
    ])('wraps %s as an unusable key', (_case, first, cause) => {
      const error = rejectionOf(first)

      expect(error.message).toBe(UNUSABLE_KEY_ERROR)
      expect(error.cause).toBeInstanceOf(Error)
      expect((error.cause as Error).message).toBe(cause)
    })

    it('wraps an exponent that decodes to no bytes with the SyntaxError BigInt throws', () => {
      const error = rejectionOf({ ...good, e: 'A' })

      expect(error.message).toBe(UNUSABLE_KEY_ERROR)
      expect(error.cause).toBeInstanceOf(SyntaxError)
    })

    it('rejects a 599-bit modulus as too small', () => {
      const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 599 })

      const error = rejectionOf({ ...good, ...publicKey.export({ format: 'jwk' }) })

      expect(error.message).toBe(UNUSABLE_KEY_ERROR)
      expect((error.cause as Error).message).toBe(TOO_SMALL)
    })

    it.each([
      ['a 600-bit modulus', undefined],
      ['an exponent of 3', 3],
    ])('accepts %s and encrypts to it', (_case, publicExponent) => {
      const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 600, publicExponent })
      register([{ ...good, ...publicKey.export({ format: 'jwk' }) }])

      const { plaintext } = decryptJwe(encrypt(), privateKey)

      expect(plaintext).toBe('a.b.c')
    })
  })

  describe('check order', () => {
    it('checks the fields before importing the key', () => {
      const error = rejectionOf({ ...good, kid: '', e: '!!!' })

      expect(error.message).toBe(SELECTION_ERROR)
    })

    it('checks the exponent encoding before the modulus', () => {
      const error = rejectionOf({ ...good, e: '!!!', n: 'AQAB' })

      expect((error.cause as Error).message).toBe('exponent is not base64')
    })

    it('checks the exponent value before the modulus', () => {
      const error = rejectionOf({ ...good, e: base64url(4), n: 'AQAB' })

      expect((error.cause as Error).message).toBe('exponent must be odd and at least 3')
    })
  })

  describe('encryption failure', () => {
    const privateA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

    it.each([
      ['sealing', undefined],
      ['sealing when a fault swaps the recipient kid', { key: privateA, kid: 'other' }],
    ])('wraps a failure while %s, naming the registered kid', (_case, recipient) => {
      register([good, second])
      const sentinel = new Error('seal failed')
      if (recipient) vi.spyOn(faults, 'recipient').mockReturnValue(recipient)
      vi.spyOn(faults, 'sealed').mockImplementation(() => {
        throw sentinel
      })

      const error = thrownBy(encrypt)

      expect(error.message).toBe('Client client-1: encrypting for kid rsa1 failed')
      expect(error.cause).toBe(sentinel)
    })

    it('wraps the encryption error when the recipient key cannot do RSA, without sealing', () => {
      register([good, second])
      const ecKey: KeyObject = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey
      vi.spyOn(faults, 'recipient').mockReturnValue({ key: ecKey, kid: 'other' })
      const sealed = vi.spyOn(faults, 'sealed')

      const error = thrownBy(encrypt)

      expect(error.message).toBe('Client client-1: encrypting for kid rsa1 failed')
      expect(error.cause).toBeInstanceOf(Error)
      expect(sealed).not.toHaveBeenCalled()
    })
  })
})
