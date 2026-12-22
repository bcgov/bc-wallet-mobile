import type { KeyObject } from 'node:crypto'
import { constants, createCipheriv, createHmac, publicEncrypt, randomBytes } from 'node:crypto'

export interface JweHeader {
  alg: string
  enc: string
  cty: string
  kid: string
}

/** A256CBC-HS512 content encryption (RFC 7518 section 5.2.2.1). */
export const encryptContent = (
  cek: Buffer,
  iv: Buffer,
  aad: Buffer,
  plaintext: Buffer
): { ciphertext: Buffer; tag: Buffer } => {
  const macKey = cek.subarray(0, 32)
  const encKey = cek.subarray(32, 64)
  // The app expects A256CBC-HS512, whose HMAC tag authenticates the ciphertext.
  // eslint-disable-next-line sonarjs/encryption-secure-mode
  const cipher = createCipheriv('aes-256-cbc', encKey, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()])
  const al = Buffer.alloc(8)
  al.writeBigUInt64BE(BigInt(aad.length) * 8n)
  const tag = createHmac('sha512', macKey)
    .update(Buffer.concat([aad, iv, ciphertext, al]))
    .digest()
    .subarray(0, 32)
  return { ciphertext, tag }
}

/** Compact JWE with a random CEK wrapped to `recipient` under RSAES-PKCS1-v1_5. */
export const encryptJwe = (plaintext: string, recipient: KeyObject, header: JweHeader): string => {
  const cek = randomBytes(64)
  const iv = randomBytes(16)
  const protectedHeader = Buffer.from(JSON.stringify(header)).toString('base64url')
  const { ciphertext, tag } = encryptContent(cek, iv, Buffer.from(protectedHeader, 'ascii'), Buffer.from(plaintext))
  const encryptedKey = publicEncrypt({ key: recipient, padding: constants.RSA_PKCS1_PADDING }, cek)
  return [protectedHeader, encryptedKey, iv, ciphertext, tag]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join('.')
}
