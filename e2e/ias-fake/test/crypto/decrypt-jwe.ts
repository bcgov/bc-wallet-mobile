import type { KeyObject } from 'node:crypto'
import {
  constants,
  createDecipheriv,
  createHmac,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  timingSafeEqual,
} from 'node:crypto'

import { DEVICE_KEY_A } from './device-keys.js'

export class JweDecryptError extends Error {}

/** The CEK unwrapped but the authentication tag does not match the header, IV and ciphertext. */
export class JweTagMismatchError extends JweDecryptError {}

// Node builds that refuse PKCS#1 v1.5 private decryption (CVE-2023-46809) cannot run the decrypter at all.
const probeKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
try {
  const known = Buffer.alloc(64, 7)
  const wrapped = publicEncrypt({ key: createPublicKey(probeKey), padding: constants.RSA_PKCS1_PADDING }, known)
  privateDecrypt({ key: probeKey, padding: constants.RSA_PKCS1_PADDING }, wrapped)
} catch (cause) {
  throw new Error(
    'This Node build refuses RSA PKCS#1 v1.5 private decryption (CVE-2023-46809): the crypto test decrypter cannot run',
    { cause }
  )
}

/**
 * Independent A256CBC-HS512 / RSA1_5 decrypter for the specs. A wrong key either throws at the RSA step
 * or, with implicit rejection, yields a random CEK that fails the tag check, so assert JweDecryptError for
 * a wrong key and JweTagMismatchError only for tampering with the right one.
 */
export const decryptJwe = (
  jwe: string,
  privateKey: KeyObject
): { header: Record<string, unknown>; plaintext: string } => {
  const segments = jwe.split('.')
  if (segments.length !== 5) {
    throw new JweDecryptError(`Expected 5 segments, got ${segments.length}`)
  }
  const [headerSegment, keySegment, ivSegment, ciphertextSegment, tagSegment] = segments as [
    string,
    string,
    string,
    string,
    string,
  ]
  const [encryptedKey, iv, ciphertext, tag] = [keySegment, ivSegment, ciphertextSegment, tagSegment].map((s) =>
    Buffer.from(s, 'base64url')
  ) as [Buffer, Buffer, Buffer, Buffer]

  let cek: Buffer
  try {
    cek = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, encryptedKey)
  } catch (cause) {
    throw new JweDecryptError('Could not unwrap the CEK with this key', { cause })
  }
  if (cek.length !== 64) {
    throw new JweDecryptError(`Unwrapped CEK is ${cek.length} bytes, expected 64`)
  }

  const aad = Buffer.from(headerSegment, 'ascii')
  const al = Buffer.alloc(8)
  al.writeBigUInt64BE(BigInt(aad.length) * 8n)
  const expected = createHmac('sha512', cek.subarray(0, 32))
    .update(Buffer.concat([aad, iv, ciphertext, al]))
    .digest()
    .subarray(0, 32)
  if (tag.length !== expected.length || !timingSafeEqual(tag, expected)) {
    throw new JweTagMismatchError('Authentication tag mismatch')
  }

  const decipher = createDecipheriv('aes-256-cbc', cek.subarray(32, 64), iv)
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  const header = JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8')) as Record<string, unknown>
  return { header, plaintext }
}
