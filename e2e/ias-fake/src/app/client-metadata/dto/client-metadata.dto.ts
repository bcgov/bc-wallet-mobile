/** Optional fields are omitted, never `null`. */
export type ClientMetadata = {
  client_ref_id: string
  client_name: string
  client_uri: string
  application_type: string
  claims_description: string
  suppress_confirmation_info: boolean
  suppress_bookmark_prompt: boolean
  allowed_identification_processes: string[]
  bc_address: boolean
  credential_types_accepted: ('app' | 'token')[]
  initiate_login_uri?: string
  client_description?: string
  policy_uri?: string
  service_listing_sort_order?: number
}

export type ClientMetadataResponse = { clients: ClientMetadata[] }
