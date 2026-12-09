import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import type { BifoldLogger } from '@bifold/core'
import type { NativeAuthorizationRequest } from 'react-native-bcsc-core'
import { getAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'

/**
 * Saves fields into the authorization request record in native secure storage, keeping the fields already
 * saved there. The record holds PII (birthdate, serial, email) and the device codes.
 *
 * @param fields - The fields to add or replace.
 * @param logger - Logs the outcome.
 * @throws AppError: the mapped native failure, e.g. NATIVE_STORAGE_WRITE_FAILED when the save is rejected.
 * Native errors keep their mapping (`throwNativeBcscError`).
 */
export const saveAuthorizationRequestFields = async (
  fields: Partial<NativeAuthorizationRequest>,
  logger: BifoldLogger
): Promise<void> => {
  try {
    const existingData = await getAuthorizationRequest()
    const mergedData = { ...existingData, ...fields }
    await setAuthorizationRequest(mergedData as NativeAuthorizationRequest)
    logger.info('Authorization request persisted to native storage')
  } catch (error) {
    logger.error('Failed to persist authorization request:', error as Error)
    throwNativeBcscError(error)
  }
}
