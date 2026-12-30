import { createPrivateKey, createPublicKey } from 'node:crypto'

import { decryptJwe, JweTagMismatchError } from '../../../../test/crypto/decrypt-jwe.js'
import { DEVICE_KEY_A } from '../../../../test/crypto/device-keys.js'
import { NIMBUS_JWE, NIMBUS_JWE_PLAINTEXT } from '../../../../test/crypto/nimbus-jwe.js'
import { RFC7518_B3 } from '../../../../test/crypto/rfc7518-b3.js'
import { encryptContent, encryptJwe } from './jwe.js'

const privateA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const publicA = createPublicKey(privateA)
const HEADER = { alg: 'RSA1_5', enc: 'A256CBC-HS512', cty: 'JWT', kid: 'rsa1' }

const hex = (value: string) => Buffer.from(value, 'hex')
const flipFirstByte = (segment: string) => {
  const bytes = Buffer.from(segment, 'base64url')
  bytes[0] = (bytes[0] ?? 0) ^ 0x01
  return bytes.toString('base64url')
}
const replaceSegment = (jwe: string, index: number, value: string) =>
  jwe
    .split('.')
    .map((segment, i) => (i === index ? value : segment))
    .join('.')

describe('encryptContent', () => {
  it('matches RFC 7518 appendix B.3 for the ciphertext and the authentication tag', () => {
    const { ciphertext, tag } = encryptContent(
      hex(RFC7518_B3.K),
      hex(RFC7518_B3.IV),
      hex(RFC7518_B3.A),
      hex(RFC7518_B3.P)
    )

    expect(ciphertext.toString('hex')).toBe(RFC7518_B3.E)
    expect(tag.toString('hex')).toBe(RFC7518_B3.T)
  })
})

describe('encryptJwe', () => {
  it('emits five segments with a string-only header and the sizes a compact JWE needs', () => {
    const jwe = encryptJwe('payload', publicA, HEADER)
    const segments = jwe.split('.')

    expect(segments).toHaveLength(5)
    const header = JSON.parse(Buffer.from(segments[0] ?? '', 'base64url').toString()) as Record<string, unknown>
    expect(header).toEqual(HEADER)
    const lengths = segments.slice(1).map((segment) => Buffer.from(segment, 'base64url').length)
    expect(lengths[0]).toBe(256)
    expect(lengths[1]).toBe(16)
    expect((lengths[2] ?? 1) % 16).toBe(0)
    expect(lengths[3]).toBe(32)
  })

  it('round-trips the plaintext', () => {
    const jwe = encryptJwe('a.signed.token', publicA, HEADER)

    expect(decryptJwe(jwe, privateA).plaintext).toBe('a.signed.token')
  })
})

describe('decryptJwe (test oracle)', () => {
  it('opens a JWE that Nimbus (the Android app version) built the same way', () => {
    expect(decryptJwe(NIMBUS_JWE, privateA)).toEqual({ header: HEADER, plaintext: NIMBUS_JWE_PLAINTEXT })
  })

  describe('with the right key', () => {
    const jwe = encryptJwe('payload', publicA, HEADER)

    it.each([
      ['tag', 4, (segment: string) => flipFirstByte(segment)],
      ['ciphertext', 3, (segment: string) => flipFirstByte(segment)],
      ['header', 0, () => Buffer.from(JSON.stringify({ ...HEADER, kid: 'rsa2' })).toString('base64url')],
    ])('rejects a tampered %s', (_name, index, tamper) => {
      const segment = jwe.split('.')[index] ?? ''

      expect(() => decryptJwe(replaceSegment(jwe, index, tamper(segment)), privateA)).toThrow(JweTagMismatchError)
    })
  })
})
