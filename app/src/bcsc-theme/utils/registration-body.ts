import { Buffer } from 'buffer'
import { Platform } from 'react-native'
import { getDeviceInfo, getRegistrationKey } from 'react-native-bcsc-core'
import { buildDeviceClaims } from './device-assertions'
import { NotificationTokens } from './push-notification-tokens'

/*
  The dynamic client registration body: what registers this device with IAS, and updates its registration. It is
  built here; native code only provides the device key, generating one when there is none.
*/

/** IAS's scope for this client. Mirrors useAuthorizationApi.tsx's IAS_SCOPE. */
const REGISTRATION_SCOPE = 'openid profile email address offline_access'

/** The device key; `n` and `e` are encoded as each platform has always sent them, because IAS stores them as sent */
export type RegistrationJWK = {
  kty: 'RSA'
  e: string
  n: string
  kid: string
  alg: 'RS512'
}

export type RegistrationBody = {
  client_name: string
  redirect_uris: string[]
  grant_types: string[]
  token_endpoint_auth_method: 'private_key_jwt'
  jwks: { keys: RegistrationJWK[] }
  /** The device claims as an unsigned JWT */
  device_info: string
  application_type: 'native'
}

export type RegistrationUpdateBody = RegistrationBody & {
  client_id: string
  scope: string
}

export type RegistrationBodyParams = {
  tokens: NotificationTokens
  /** App Store receipt (iOS) or Play Integrity token (Android); left out when empty */
  attestation?: string | null
  /** Sent as the client name; the device name when empty */
  nickname?: string | null
}

/** Unpadded base64url of the UTF-8 text. The on-device Buffer polyfill has no 'base64url' encoding. */
const base64UrlEncode = (text: string): string =>
  Buffer.from(text, 'utf8').toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** An `alg: none` JWT, with the header each platform has always sent: Android's adds `typ` */
const createUnsignedJWT = (claims: object): string => {
  const header = Platform.OS === 'android' ? { alg: 'none', typ: 'JWT' } : { alg: 'none' }
  return `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}.`
}

/**
 * Creates the body that registers this device: its claims, unsigned, and its key.
 *
 * @param params - The push tokens, attestation and nickname
 * @returns The body, for the request to serialize
 * @throws The native rejection when the device key can't be read or generated
 */
export const createRegistrationBody = async ({
  tokens,
  attestation,
  nickname,
}: RegistrationBodyParams): Promise<RegistrationBody> => {
  const [device, key] = await Promise.all([getDeviceInfo(), getRegistrationKey()])

  const deviceInfoClaims = {
    ...buildDeviceClaims(device, tokens),
    ...(attestation ? { attestation } : {}),
  }

  return {
    client_name: nickname || device.deviceName,
    redirect_uris: ['http://localhost:8080/'],
    grant_types: ['authorization_code'],
    token_endpoint_auth_method: 'private_key_jwt',
    jwks: { keys: [{ kty: 'RSA', e: key.e, n: key.n, kid: key.id, alg: 'RS512' }] },
    device_info: createUnsignedJWT(deviceInfoClaims),
    application_type: 'native',
  }
}

/**
 * Creates the body that updates this device's registration: the registration body, the client ID and its scope.
 *
 * @param clientId - The registration being updated
 * @param params - The push tokens, attestation and nickname
 * @returns The body, for the request to serialize
 * @throws The native rejection when the device key can't be read or generated
 */
export const createRegistrationUpdateBody = async (
  clientId: string,
  params: RegistrationBodyParams
): Promise<RegistrationUpdateBody> => ({
  ...(await createRegistrationBody(params)),
  client_id: clientId,
  scope: REGISTRATION_SCOPE,
})
