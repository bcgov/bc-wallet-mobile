import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { selectCardInfo } from '@/bcsc-theme/state/card-info/selectors'
import { selectDeviceCodes } from '@/bcsc-theme/state/device-codes/selectors'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { selectAdditionalEvidence } from '@/bcsc-theme/state/evidence/selectors'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { MutableRefObject, useCallback, useRef } from 'react'

/** The device code a scan created, until a cleanup undoes it. A credential: kept in memory only, never logged. */
export type ScanDeviceCodeRef = MutableRefObject<string | undefined>

// A scan's own authorization is undone whatever else is saved; any other only when nothing has been collected
const hasSomethingToUndo = (state: BCState, scanDeviceCode: string | undefined): boolean => {
  const { deviceCode } = selectDeviceCodes(state)
  // No saved code is a scan that failed between authorizing and saving
  const isScanCode = !deviceCode || deviceCode === scanDeviceCode
  if (scanDeviceCode && isScanCode) {
    return true
  }
  return Boolean(deviceCode) && !selectCardInfo(state).serial && !selectAdditionalEvidence(state).length
}

/**
 * Undoes the device authorization an abandoned transfer may have left. IAS still considers the client registered from
 * that authorization, so a later verification attempt (BCSC, Non BCSC) would run into an 'invalid_registration_request'
 * error, and a saved device code makes the address step look done. Cycles the registration and drops the device code;
 * a no-op when there is nothing to undo. A scanner passes its `ScanDeviceCodeRef`, which is cleared once undone.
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

  return useCallback(
    async (scanDeviceCodeRef?: ScanDeviceCodeRef) => {
      // A scanner must not delete a client that IAS has issued tokens to: it holds the transferred account
      const holdsAccount = scanDeviceCodeRef && storeRef.current.bcscSecure.refreshToken
      if (holdsAccount || !hasSomethingToUndo(storeRef.current, scanDeviceCodeRef?.current)) {
        return
      }

      try {
        await registrationServiceRef.current.cycleRegistration()
        if (scanDeviceCodeRef) {
          scanDeviceCodeRef.current = undefined
        }
      } catch (error) {
        logger.error(
          '[useAbandonedTransferCleanup] Failed to cycle registration after abandoned transfer',
          error as Error
        )
      }

      try {
        await clearDeviceCodes()
      } catch {
        // The removal already logged the failure; swallowing it here keeps the cleanup from throwing
      }
    },
    [clearDeviceCodes, logger]
  )
}
