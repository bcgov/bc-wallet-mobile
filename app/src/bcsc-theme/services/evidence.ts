import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import type { BifoldLogger } from '@bifold/core'
import type { EvidenceMetadata } from 'react-native-bcsc-core'
import { setEvidence } from 'react-native-bcsc-core'

/**
 * Saves the IDs a user collects to verify into native secure storage, replacing the list saved there. Unlock
 * reads them back, so the IDs survive an auto-lock.
 *
 * @param evidence - Every ID, in the order they were chosen.
 * @param logger - Logs the outcome, never an ID: they hold personal data.
 * @throws AppError: the mapped native failure, e.g. NATIVE_STORAGE_WRITE_FAILED when the save is rejected.
 * Native errors keep their mapping (`throwNativeBcscError`).
 */
export const saveEvidence = async (evidence: EvidenceMetadata[], logger: BifoldLogger): Promise<void> => {
  try {
    await setEvidence(evidence)
    logger.info('Evidence persisted to native storage')
  } catch (error) {
    logger.error('Failed to persist evidence metadata:', error as Error)
    throwNativeBcscError(error)
  }
}
