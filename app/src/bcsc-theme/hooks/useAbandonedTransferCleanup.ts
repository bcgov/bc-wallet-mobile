import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { selectCardInfo } from '@/bcsc-theme/state/card-info/selectors'
import { selectDeviceCodes } from '@/bcsc-theme/state/device-codes/selectors'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { selectAdditionalEvidence } from '@/bcsc-theme/state/evidence/selectors'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useRef } from 'react'

/**
 * Undoes the device authorization an abandoned transfer may have left. IAS still considers the client registered from
 * that authorization, so a later verification attempt (BCSC, Non BCSC) would run into an 'invalid_registration_request'
 * error, and a saved device code makes the address step look done. Cycles the registration and drops the device code;
 * a no-op when there is nothing to undo.
 */
export const useAbandonedTransferCleanup = () => {
  const [store] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { clearDeviceCodes } = useDeviceCodes()
  const registrationService = useRegistrationService()
  const storeRef = useRef(store)
  const registrationServiceRef = useRef(registrationService)

  // Refs keep the callback stable, so a caller's focus effect doesn't re-run on every store change
  storeRef.current = store
  registrationServiceRef.current = registrationService

  return useCallback(async () => {
    const { deviceCode } = selectDeviceCodes(storeRef.current)
    if (!deviceCode || selectCardInfo(storeRef.current).serial || selectAdditionalEvidence(storeRef.current).length) {
      return
    }

    try {
      await registrationServiceRef.current.cycleRegistration()
    } catch (error) {
      logger.error(
        '[useAbandonedTransferCleanup] Failed to cycle registration after abandoned transfer',
        error as Error
      )
    }

    try {
      await clearDeviceCodes()
    } catch (error) {
      logger.error('[useAbandonedTransferCleanup] Failed to clear transfer device authorization', error as Error)
    }
  }, [clearDeviceCodes, logger])
}
