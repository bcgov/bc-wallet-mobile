import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { popToThenPush, RouteToPush } from '@/bcsc-theme/utils/pop-to-then-navigate'
import { useAlerts } from '@/hooks/useAlerts'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { NavigationProp, useFocusEffect } from '@react-navigation/native'
import { useCallback, useRef, useState } from 'react'

/**
 * Moves the user from a failed or wrong card scan into the non-BCSC flow: saves the card process,
 * clears any half-scanned card data, then opens `routes` above IdentitySelection so back walks
 * down through them to it.
 *
 * Repeat calls while one is in flight are ignored, and `isEntering` lets the screen spin the pressed
 * button and lock its other inputs while the writes run. If the user leaves the screen meanwhile (back),
 * the writes finish but nothing navigates. A failed storage write alerts the user, keeps them on the
 * current screen and allows a retry. The guard clears when the screen regains focus, so a screen left
 * mounted under the non-BCSC flow works again when the user comes back to it.
 *
 * @param navigation - The verify stack navigation of the calling screen.
 * @param logTag - Prefix for log lines, such as `[CardScanningError]`.
 */
export const useEnterNonBcscFlow = (
  navigation: Pick<NavigationProp<BCSCVerifyStackParams>, 'dispatch' | 'isFocused'>,
  logTag: string
) => {
  const [store] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { updateCardProcess, deleteScannedCardData } = useSecureActions()
  const { failedToWriteToLocalStorageAlert } = useAlerts()
  // The ref guards synchronously against a double tap; the state drives the UI.
  const isEnteringRef = useRef(false)
  const [isEntering, setIsEntering] = useState(false)

  const setEntering = useCallback((value: boolean) => {
    isEnteringRef.current = value
    setIsEntering(value)
  }, [])

  // Cleared on focus, not after navigating, so a quick second tap during the transition stays ignored.
  useFocusEffect(
    useCallback(() => {
      setEntering(false)
    }, [setEntering])
  )

  const hasScannedCardData = Boolean(store.bcscSecure.birthdate || store.bcscSecure.serial)

  /**
   * @param routes - The non-BCSC flow routes to open above IdentitySelection, in order.
   * @param reason - Why the user is leaving, for the log. Must not hold card data.
   */
  const enterNonBcscFlow = useCallback(
    async (routes: readonly RouteToPush<BCSCVerifyStackParams>[], reason: string) => {
      if (isEnteringRef.current) {
        return
      }
      setEntering(true)

      try {
        logger.info(`${logTag} ${reason}, entering the non-BCSC flow`)
        if (hasScannedCardData) {
          await deleteScannedCardData()
        }
        await updateCardProcess(CardProcess.NonBCSC)

        // The user went back while the writes ran; don't pull them into the flow they left.
        if (!navigation.isFocused()) {
          return
        }

        popToThenPush<BCSCVerifyStackParams>(navigation, BCSCScreens.IdentitySelection, routes)
      } catch (error) {
        logger.error(`${logTag} Failed to enter the non-BCSC flow`, error as Error)
        failedToWriteToLocalStorageAlert(error)
        setEntering(false)
      }
    },
    [
      logger,
      logTag,
      navigation,
      updateCardProcess,
      deleteScannedCardData,
      failedToWriteToLocalStorageAlert,
      hasScannedCardData,
      setEntering,
    ]
  )

  return { enterNonBcscFlow, isEntering }
}
