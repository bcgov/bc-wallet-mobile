export type IdentityClaims = {
  family_name: string
  given_name?: string
  bcsc_card_type?: 'BC Services Card Photo' | 'BC Services Card Combo' | 'BC Services Card Non-Photo'
  bcsc_account_type: 'BC Services Card with photo' | 'BC Services Card without photo' | 'Other - no BC Services Card'
  acr: number
  bcsc_event: 'Authorization' | 'Expire' | 'Renewal' | 'Replace'
  bcsc_status_date: number
  bcsc_devices_count: number
  bcsc_max_devices: number
  bcsc_reason: 'Approved by Agent' | 'Expired by System' | 'Renewed by Card Renew' | 'Replaced by Card Replace'
  hasActivePersonCredential: boolean
}

export type IdTokenClaims = IdentityClaims & {
  iat: number
  exp: number
  iss: string
  sub: string
  aud: string
  jti: string
  kid: string
}
