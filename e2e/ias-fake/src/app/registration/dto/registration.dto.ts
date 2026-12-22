import type { ClientRegistration } from '../../../common/store/client.store.js'

/** The same for every device client, whatever the request asks for. */
export type DevicePolicy = {
  redirect_uris: string[]
  token_endpoint_auth_method: 'private_key_jwt'
  scope: string
  grant_types: string[]
  response_types: string[]
  request_object_signing_alg: 'RS512'
  userinfo_signed_response_alg: 'RS512'
  userinfo_encrypted_response_alg: 'RSA1_5'
  userinfo_encrypted_response_enc: 'A256CBC-HS512'
  id_token_signed_response_alg: 'RS512'
  id_token_encrypted_response_alg: 'RSA1_5'
  id_token_encrypted_response_enc: 'A256CBC-HS512'
  token_endpoint_auth_signing_alg: 'RS512'
  default_max_age: number
  require_auth_time: boolean
  default_acr_values: string[]
}

export type RegistrationResponse = DevicePolicy & {
  client_id: string
  /** Seconds since the epoch. */
  client_id_issued_at: number
  registration_access_token: string
  registration_client_uri: string
  client_name?: string
  jwks: ClientRegistration['jwks']
}

export type RegistrationError = { error: string; error_description: string }
