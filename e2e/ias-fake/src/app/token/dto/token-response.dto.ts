export type TokenResponse = {
  access_token: string
  token_type: 'Bearer'
  refresh_token: string
  expires_in: number
  scope: string
  id_token: string
}

export type TokenError = { error: string; error_description: string }
