import type { CardTypeDescription } from '../../token/services/id-token-claims.js'

export type UserinfoIdentityClaims = {
  family_name?: string
  given_name?: string
  given_names?: string
  display_name?: string
  birthdate: string
  gender?: string
  address?: { formatted: string }
  email?: string
  email_verified?: true
  picture?: string
  card_type?: CardTypeDescription
  card_expiry: string
}

export type UserinfoClaims = UserinfoIdentityClaims & {
  sub: string
  aud: string
  iss: string
  iat: number
  jti: string
}
