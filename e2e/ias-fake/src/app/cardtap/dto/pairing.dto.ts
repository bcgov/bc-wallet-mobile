/** A flat string map; the app's `PairingCodeLoginClientMetadata` types the first eight. */
export type PairingLoginResponse = {
  transaction_id: string
  client_ref_id: string
  client_name: string
  client_uri: string
  initiate_login_uri: string
  policy_uri: string
  application_type: string
  usage_date: string
  redirect_uri?: string
}

export type PairingCodeIssued = {
  pairing_code: string
  client_ref_id: string
  client_name: string
}
