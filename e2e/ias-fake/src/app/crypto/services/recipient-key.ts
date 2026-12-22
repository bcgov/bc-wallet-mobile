import type { KeyObject } from 'node:crypto'
import { createPublicKey } from 'node:crypto'

export const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

// RSAES-PKCS1-v1_5 needs the modulus to hold the 64-byte CEK plus 11 bytes of padding.
const MIN_MODULUS_BITS = (64 + 11) * 8

// A type alias, not an interface: an interface is not assignable to Record<string, unknown>.
type RecipientJwk = { kid: string; n: string; e: string }

interface RecipientKey {
  key: KeyObject
  kid: string
}

const isRecipientJwk = (jwk: Record<string, unknown>): jwk is RecipientJwk =>
  [jwk.kid, jwk.n, jwk.e].every(isNonEmptyString)

const selectRecipientJwk = (clientId: string, keys: readonly Record<string, unknown>[]): RecipientJwk => {
  const first = keys[0]
  if (!first) {
    throw new Error(`Client ${clientId} has no registered key to encrypt to`)
  }
  if (!isRecipientJwk(first)) {
    throw new Error(`Client ${clientId}: keys[0] needs non-empty string kid, n and e`)
  }
  return first
}

// Mobile apps register base64url (Android) or standard base64 (iOS), and Buffer decodes both.
const parseExponent = (e: string): bigint => {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(e)) {
    throw new Error('exponent is not base64')
  }
  return BigInt(`0x${Buffer.from(e, 'base64').toString('hex')}`)
}

const assertUsableExponent = (e: string): void => {
  const exponent = parseExponent(e)
  if (exponent < 3n || exponent % 2n === 0n) {
    throw new Error('exponent must be odd and at least 3')
  }
}

const assertWrapsCek = (key: KeyObject): void => {
  if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < MIN_MODULUS_BITS) {
    throw new Error('modulus is too small to wrap a 64-byte key')
  }
}

// Node imports a malformed n or e as a zero-valued key without error, so the key is checked after the import.
const importRecipientKey = (n: string, e: string): KeyObject => {
  assertUsableExponent(e)
  const key = createPublicKey({ key: { kty: 'RSA', n, e }, format: 'jwk' })
  assertWrapsCek(key)
  return key
}

/** @throws Error when the client has no usable keys[0]; it never falls through to keys[1]. */
export const recipientKeyFor = (clientId: string, keys: readonly Record<string, unknown>[]): RecipientKey => {
  const { kid, n, e } = selectRecipientJwk(clientId, keys)
  try {
    return { key: importRecipientKey(n, e), kid }
  } catch (cause) {
    throw new Error(`Client ${clientId}: keys[0] (kid ${kid}) is not a usable RSA key`, { cause })
  }
}
