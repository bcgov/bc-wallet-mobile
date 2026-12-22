import { decodeJwt, type JWTPayload } from 'jose'

import { CardtapError } from '../errors/cardtap.error.js'

export type PairingChallenge = { challenge: string; challengeSource: unknown }

const assertionField = (body: unknown): string | undefined => {
  const assertion = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).assertion : undefined
  return typeof assertion === 'string' && assertion !== '' ? assertion : undefined
}

/**
 * Decodes the posted assertion without verifying it.
 * @throws CardtapError 400 when `assertion` is missing or not a JWT, 401 when it has no `challenge` claim.
 */
export const readChallenge = (body: unknown): PairingChallenge => {
  const assertion = assertionField(body)
  if (assertion === undefined) throw new CardtapError(400)
  let claims: JWTPayload
  try {
    claims = decodeJwt(assertion)
  } catch {
    throw new CardtapError(400)
  }
  if (typeof claims.challenge !== 'string') throw new CardtapError(401)
  return { challenge: claims.challenge, challengeSource: claims.challenge_source }
}
