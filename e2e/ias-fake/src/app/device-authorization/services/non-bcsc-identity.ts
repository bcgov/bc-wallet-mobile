import { decodeJwt, decodeProtectedHeader } from 'jose'

import { CardType, Identity, IdentityAddress } from '../../../common/store/identity.store.js'
import type { IdTokenHintAddress, IdTokenHintClaims } from '../dto/id-token-hint.dto.js'
import { isCalendarDate, text } from './request-fields.js'

// The app sends gender words; the identity stores the card's one-letter codes.
const GENDER_CODES = new Map([
  ['male', 'M'],
  ['female', 'F'],
  ['unknown', 'U'],
])

const addressOf = (claim: unknown): IdentityAddress => {
  const hint: IdTokenHintAddress = typeof claim === 'object' && claim !== null ? claim : {}
  return {
    streetAddress: text(hint.street_address) ?? '',
    locality: text(hint.locality) ?? '',
    region: text(hint.region) ?? '',
    postalCode: text(hint.postal_code) ?? '',
    country: text(hint.country) ?? '',
  }
}

// decodeJwt reads only the payload, so the protected header is parsed too: a hint with a malformed one is not a JWS.
const decodeClaims = (hint: string): IdTokenHintClaims | undefined => {
  try {
    decodeProtectedHeader(hint)
    return decodeJwt(hint)
  } catch {
    return undefined
  }
}

/**
 * Builds the registration's identity from an `id_token_hint`, read without verifying it.
 * Returns undefined when the hint is not a JWT with a JSON header and payload, or its `birthdate` is not a real date.
 */
export const nonBcscIdentity = (hint: string, id: string): Identity | undefined => {
  const claims = decodeClaims(hint)
  const birthdate = claims?.birthdate
  if (!claims || typeof birthdate !== 'string' || !isCalendarDate(birthdate)) return undefined

  const middleNames = text(claims.middle_name)
  const gender = typeof claims.gender === 'string' ? GENDER_CODES.get(claims.gender) : undefined
  return {
    id,
    cardType: CardType.NA,
    birthdate,
    givenName: text(claims.given_name) ?? '',
    familyName: text(claims.family_name) ?? '',
    ...(middleNames ? { middleNames } : {}),
    ...(gender ? { gender } : {}),
    address: addressOf(claims.address),
  }
}
