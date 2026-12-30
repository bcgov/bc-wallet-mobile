import { decodeJwt } from 'jose'

import { DeviceCodeRecord, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { bearerToken } from '../../bearer-auth/bearer-token.js'
import { unauthorized } from '../errors/evidence.error.js'
import { field } from './body-field.js'

const decodedClaims = (token: string): Record<string, unknown> | undefined => {
  try {
    return decodeJwt(token)
  } catch {
    return undefined
  }
}

const bearerClaims = (authorization: string | undefined): Record<string, unknown> | undefined => {
  const token = bearerToken(authorization)
  return token === undefined ? undefined : decodedClaims(token)
}

const isIssuedTo = (record: DeviceCodeRecord, clientId: string | undefined): boolean =>
  clientId !== undefined && record.clientId === clientId

/**
 * Decodes the pre-verification JWT without verifying it and finds the device code it names.
 * @throws EvidenceError 401 unless `client_id` and `device_code` name a device code issued to that client.
 */
export const authenticate = (deviceCodes: DeviceCodeStore, authorization: string | undefined): DeviceCodeRecord => {
  const claims = bearerClaims(authorization)
  const deviceCode = field(claims, 'device_code')
  const record = deviceCode === undefined ? undefined : deviceCodes.get(deviceCode)
  if (record === undefined || !isIssuedTo(record, field(claims, 'client_id'))) throw unauthorized()
  return record
}
