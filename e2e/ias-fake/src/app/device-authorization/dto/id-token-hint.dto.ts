/** The claims the app's `authorizeDeviceWithUnknownBCSC` signs; the hint is unverified, so each is untrusted. */
export type IdTokenHintClaims = {
  family_name?: unknown
  given_name?: unknown
  middle_name?: unknown
  birthdate?: unknown
  gender?: unknown
  address?: unknown
}

export type IdTokenHintAddress = {
  street_address?: unknown
  locality?: unknown
  region?: unknown
  postal_code?: unknown
  country?: unknown
}
