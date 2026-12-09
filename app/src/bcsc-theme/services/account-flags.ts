import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import type { BifoldLogger } from '@bifold/core'
import type { AccountFlags } from 'react-native-bcsc-core'
import { getAccountFlags, setAccountFlags } from 'react-native-bcsc-core'

/**
 * Saves fields into the account flags record in native secure storage, keeping the fields already saved
 * there. Unlock reads the record back, so the email and the verification steps survive an auto-lock.
 *
 * @param fields - The fields to add or replace.
 * @param logger - Logs the outcome.
 * @throws AppError: the mapped native failure, e.g. NATIVE_STORAGE_WRITE_FAILED when the save is rejected.
 * Native errors keep their mapping (`throwNativeBcscError`).
 */
export const saveAccountFlagsFields = async (fields: AccountFlags, logger: BifoldLogger): Promise<void> => {
  try {
    const existingFlags = await getAccountFlags()
    await setAccountFlags({ ...existingFlags, ...fields })
    logger.info('Account flags persisted to native storage')
  } catch (error) {
    logger.error('Failed to persist account flags:', error as Error)
    throwNativeBcscError(error)
  }
}
