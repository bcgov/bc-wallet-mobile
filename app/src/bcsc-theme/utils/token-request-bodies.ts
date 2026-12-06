import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { Platform } from 'react-native'
import { getDeviceInfo, signJWT } from 'react-native-bcsc-core'
// uuid draws from crypto.getRandomValues, which Hermes doesn't provide
import 'react-native-get-random-values'
import { v4 as uuidv4 } from 'uuid'

/*
  Token request bodies for the session refresh and the device code exchange. The client assertion claims and the form
  text are built here; native code only signs the claims.
*/

const CLIENT_ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const DEVICE_CODE_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'
const CLIENT_ASSERTION_LIFETIME_SECONDS = 3600

export type RefreshTokenRequestParams = {
  issuer: string
  clientId: string
  refreshToken: string
}

export type DeviceCodeRequestParams = {
  issuer: string
  clientId: string
  deviceCode: string
  /** The code the user was given to confirm the device */
  confirmationCode: string
}

/**
 * Identifies the assertion. iOS has always sent the vendor ID, constant per install, and Android a new UUID each time;
 * kept as shipped until the server side is confirmed (#4421).
 */
const createJwtId = async (): Promise<string> => {
  if (Platform.OS !== 'ios') {
    return uuidv4()
  }

  const { appSetId } = await getDeviceInfo()
  if (!appSetId) {
    throw AppError.fromErrorDefinition(ErrorRegistry.UUID_NOT_FOUND, {
      cause: Object.assign(new Error('UUID not found for the device.'), { code: 'E_UUID_NOT_FOUND' }),
    })
  }

  return appSetId
}

const requireAll = (params: Record<string, string>): void => {
  if (Object.values(params).some((value) => !value)) {
    throw new Error(`All parameters (${Object.keys(params).join(', ')}) are required`)
  }
}

const createClientAssertion = async (
  issuer: string,
  clientId: string,
  extraClaims: Record<string, string> = {}
): Promise<string> => {
  const iat = Math.floor(Date.now() / 1000)

  const claims = {
    aud: issuer,
    iss: clientId,
    sub: clientId,
    iat,
    exp: iat + CLIENT_ASSERTION_LIFETIME_SECONDS,
    jti: await createJwtId(),
    ...extraClaims,
  }

  return signJWT(JSON.stringify(claims))
}

/**
 * Creates the form body that exchanges a refresh token for new tokens, with a client assertion signed by the device key.
 *
 * The values are sent as written, with no URL encoding, in a fixed parameter order.
 *
 * @param params - The account's issuer and client ID, and the refresh token
 * @returns The form body, for `application/x-www-form-urlencoded`
 * @throws Error when a parameter is empty, or the native rejection when signing fails
 */
export const createRefreshTokenRequestBody = async ({
  issuer,
  clientId,
  refreshToken,
}: RefreshTokenRequestParams): Promise<string> => {
  requireAll({ issuer, clientId, refreshToken })

  const assertion = await createClientAssertion(issuer, clientId)

  return `grant_type=refresh_token&client_id=${clientId}&client_assertion_type=${CLIENT_ASSERTION_TYPE}&client_assertion=${assertion}&refresh_token=${refreshToken}`
}

/**
 * Creates the form body that exchanges a device code for tokens, with a client assertion signed by the device key that
 * also carries the confirmation code.
 *
 * The values are sent as written, with no URL encoding, in a fixed parameter order.
 *
 * @param params - The account's issuer and client ID, the device code and the confirmation code
 * @returns The form body, for `application/x-www-form-urlencoded`
 * @throws Error when a parameter is empty, or the native rejection when signing fails
 */
export const createDeviceCodeRequestBody = async ({
  issuer,
  clientId,
  deviceCode,
  confirmationCode,
}: DeviceCodeRequestParams): Promise<string> => {
  requireAll({ issuer, clientId, deviceCode, confirmationCode })

  const assertion = await createClientAssertion(issuer, clientId, { code: confirmationCode })

  return `grant_type=${DEVICE_CODE_GRANT_TYPE}&device_code=${deviceCode}&code=${confirmationCode}&client_id=${clientId}&client_assertion_type=${CLIENT_ASSERTION_TYPE}&client_assertion=${assertion}`
}
