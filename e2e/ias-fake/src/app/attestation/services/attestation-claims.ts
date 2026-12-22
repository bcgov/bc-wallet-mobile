import type { JWTPayload } from 'jose'
import { decodeJwt, decodeProtectedHeader } from 'jose'

import type { AttestationClaims } from '../dto/attestation.dto.js'
import { AttestationError } from '../errors/attestation.error.js'

export const ATTESTATION_CLOCK_SKEW_SECONDS = 60

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

const isAudience = (aud: unknown): boolean => isText(aud) || (Array.isArray(aud) && aud.length > 0 && aud.every(isText))

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const decoded = (attestation: string): JWTPayload | undefined => {
  try {
    const { alg } = decodeProtectedHeader(attestation)
    return isText(alg) && alg !== 'none' ? decodeJwt(attestation) : undefined
  } catch {
    return undefined
  }
}

const structured = ({ iss, sub, jti, exp, aud }: JWTPayload): AttestationClaims | undefined =>
  isText(iss) && isText(sub) && isText(jti) && isAudience(aud) && isFiniteNumber(exp)
    ? { jti, approverClientId: sub, exp }
    : undefined

/**
 * Reads the attestation, never verifying its signature. `aud` is checked by form only:
 * the host the app signs can differ from the fake's.
 * @throws AttestationError 400 for a header or claim that fails the structure, or an expired attestation.
 */
export const readAttestation = (attestation: string, now: Date): AttestationClaims => {
  const claims = structured(decoded(attestation) ?? {})
  if (claims === undefined) throw new AttestationError(400)
  if (now.getTime() > (claims.exp + ATTESTATION_CLOCK_SKEW_SECONDS) * 1000) throw new AttestationError(400)
  return claims
}
