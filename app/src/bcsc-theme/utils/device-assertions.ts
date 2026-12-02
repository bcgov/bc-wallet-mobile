import { hmac } from '@noble/hashes/hmac'
import { sha256 } from '@noble/hashes/sha2'
import { Buffer } from 'buffer'
import { ChallengeSource, encryptJWE, getDeviceInfo, JWK, NativeDeviceInfo, signJWT } from 'react-native-bcsc-core'
// uuid draws from crypto.getRandomValues, which Hermes doesn't provide
import 'react-native-get-random-values'
import { v4 as uuidv4 } from 'uuid'
import { NotificationTokens } from './push-notification-tokens'

/*
  Device assertions are tokens signed with the device key: the quick login token (a service's `login_hint`) and the
  pairing code assertion. Their claims are built here; native code only signs them and encrypts the quick login token.
*/

/** The device claims both assertions carry */
export type DeviceClaims = {
  system_name: string
  system_version: string
  device_name: string
  device_id: string
  device_model: string
  device_token: string
  fcm_device_token: string
  mobile_id_version: string
  mobile_id_build: string
  app_set_id: string
  has_other_accounts: boolean
}

export type QuickLoginTokenParams = {
  accessToken: string
  clientId: string
  issuer: string
  /** The service being logged in to */
  clientRefId: string
  /** The server key the token is encrypted to */
  jwk: JWK
  tokens: NotificationTokens
}

export type PairingAssertionParams = {
  /** The pairing code the user entered or scanned */
  code: string
  issuer: string
  clientId: string
  challengeSource: ChallengeSource
  tokens: NotificationTokens
}

/**
 * Builds the device claims from the platform's values and the push tokens.
 *
 * @param device - Values from `getDeviceInfo`
 * @param tokens - Push tokens; the APNS token is iOS only
 * @returns The claims, with an empty `device_token` when there is no APNS token
 */
export const buildDeviceClaims = (
  device: NativeDeviceInfo,
  { fcmDeviceToken, deviceToken }: NotificationTokens
): DeviceClaims => ({
  system_name: device.systemName,
  system_version: device.systemVersion,
  device_name: device.deviceName,
  device_id: device.deviceId,
  device_model: device.deviceModel,
  device_token: deviceToken ?? '',
  fcm_device_token: fcmDeviceToken,
  mobile_id_version: device.appVersion,
  mobile_id_build: device.appBuild,
  app_set_id: device.appSetId,
  has_other_accounts: false,
})

const nowInSeconds = (): number => Math.floor(Date.now() / 1000)

/** HMAC-SHA256 keyed with the access token over the lowercased client ID then the JWT ID, base64 encoded */
const createQuickLoginNonce = (accessToken: string, clientId: string, jwtId: string): string => {
  const mac = hmac(sha256, Buffer.from(accessToken, 'utf8'), Buffer.from(clientId.toLowerCase() + jwtId, 'utf8'))
  return Buffer.from(mac).toString('base64')
}

/**
 * Creates the quick login token: device and login claims, signed with the device key, then encrypted to the server key.
 *
 * @param params - The session, service, server key and push tokens
 * @returns The encrypted token, for the service's `login_hint`
 * @throws Error when a required value is empty, or the native rejection when signing or encrypting fails
 */
export const createQuickLoginToken = async ({
  accessToken,
  clientId,
  issuer,
  clientRefId,
  jwk,
  tokens,
}: QuickLoginTokenParams): Promise<string> => {
  if (!accessToken || !clientId || !issuer || !clientRefId || !tokens.fcmDeviceToken) {
    throw new Error('Quick login needs an access token, client ID, issuer, client reference ID and FCM token')
  }

  const device = await getDeviceInfo()
  const jwtId = uuidv4()

  const claims = {
    ...buildDeviceClaims(device, tokens),
    aud: issuer,
    // Lowercased, as in the nonce
    iss: clientId.toLowerCase(),
    client_ref_id: clientRefId,
    nonce: createQuickLoginNonce(accessToken, clientId, jwtId),
    iat: nowInSeconds(),
    jti: jwtId,
  }

  const signed = await signJWT(JSON.stringify(claims))
  return encryptJWE(signed, jwk)
}

/**
 * Creates the assertion that logs in to a service with a pairing code: device and challenge claims, signed with the
 * device key.
 *
 * @param params - The code, how it was entered, the account and push tokens
 * @returns The signed assertion
 * @throws The native rejection when signing fails
 */
export const createPairingAssertion = async ({
  code,
  issuer,
  clientId,
  challengeSource,
  tokens,
}: PairingAssertionParams): Promise<string> => {
  const device = await getDeviceInfo()

  const claims = {
    ...buildDeviceClaims(device, tokens),
    aud: issuer,
    iss: clientId,
    iat: nowInSeconds(),
    challenge: code,
    challenge_source: challengeSource,
    apns_token: tokens.deviceToken ?? '',
  }

  return signJWT(JSON.stringify(claims))
}
