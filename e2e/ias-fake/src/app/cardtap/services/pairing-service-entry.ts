import type { ClientMetadata } from '../../client-metadata/dto/client-metadata.dto.js'
import type { PairingLoginResponse } from '../dto/pairing.dto.js'

export type ClientList = (urlFor: (path: string) => string) => ClientMetadata[]

// Sample Service Alpha: the one listed service that carries both optional URIs the app's type requires.
const ALPHA_REF = '00000000-0000-4000-8000-000000000002'

export type AlphaService = Pick<
  PairingLoginResponse,
  'client_ref_id' | 'client_name' | 'client_uri' | 'application_type' | 'initiate_login_uri' | 'policy_uri'
>

/** @throws Error (a 500) when the list lacks Alpha or a URI the app requires, so no code is saved or spent on it. */
export const alphaService = (clients: ClientList, urlFor: (path: string) => string): AlphaService => {
  const alpha = clients(urlFor).find((client) => client.client_ref_id === ALPHA_REF)
  if (alpha === undefined) throw new Error('The client list has no Sample Service Alpha')
  const { initiate_login_uri, policy_uri } = alpha
  if (initiate_login_uri === undefined || policy_uri === undefined) {
    throw new Error('Sample Service Alpha lacks initiate_login_uri or policy_uri')
  }
  return {
    client_ref_id: alpha.client_ref_id,
    client_name: alpha.client_name,
    client_uri: alpha.client_uri,
    application_type: alpha.application_type,
    initiate_login_uri,
    policy_uri,
  }
}
