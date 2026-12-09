import { InternetStatusSystemCheck } from '@/services/system-checks/InternetStatusSystemCheck'
import { getClockReading, ServerClockSkewSystemCheck } from '@/services/system-checks/ServerClockSkewSystemCheck'
import { runSystemChecks } from '@/services/system-checks/system-checks'
import { canShowSystemModal, isSystemModalFocused } from '@/services/system-checks/system-modal'
import { TOKENS, useServices, useStore } from '@bifold/core'
import NetInfo from '@react-native-community/netinfo'
import { useNavigation } from '@react-navigation/native'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useServerStatus } from '../contexts/ServerStatusContext'
import { BCSCModals } from '../types/navigators'

/**
 * Runs the checks that raise a blocking system modal (no internet, device clock off) once on each phase stack,
 * and the clock check again on each new server status, which closes the clock screen once the clock is fixed.
 *
 * Those checks first run at startup, often on the LoadingScreen, which is not a navigator, and a phase change
 * swaps out the stack a modal was on. Once per stack, so screens opened over a modal (the help centre) don't
 * bring it back.
 */
export const useSystemModalsOnPhaseStack = (): void => {
  const { t } = useTranslation()
  const [, dispatch] = useStore()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { serverStatus } = useServerStatus()
  const navigation = useNavigation()
  const checkedStackKeyRef = useRef<string | undefined>(undefined)
  const serverStatusRef = useRef(serverStatus)
  serverStatusRef.current = serverStatus

  const utils = useMemo(() => ({ dispatch, translation: t, logger }), [dispatch, t, logger])

  useEffect(() => {
    return navigation.addListener('state', async () => {
      const state = navigation.getState()
      const stackKey = state?.key

      if (!stackKey) {
        return
      }

      if (stackKey === checkedStackKeyRef.current) {
        // Back on the clock screen (from help): a status that arrived while it was covered may show it fixed.
        // Only the success path, so a failed reading never reopens anything over another screen.
        const clockCheck = new ServerClockSkewSystemCheck(getClockReading(serverStatusRef.current), navigation, utils)
        if (isSystemModalFocused(state, BCSCModals.ClockSkew) && clockCheck.runCheck()) {
          clockCheck.onSuccess()
        }
        return
      }

      // Every phase stack registers both modals
      if (!canShowSystemModal(state, BCSCModals.InternetDisconnected)) {
        return
      }

      checkedStackKeyRef.current = stackKey

      const { isConnected, isInternetReachable } = await NetInfo.fetch()

      await runSystemChecks(
        [
          new InternetStatusSystemCheck(isConnected, isInternetReachable, navigation, logger),
          new ServerClockSkewSystemCheck(getClockReading(serverStatusRef.current), navigation, utils),
        ],
        logger
      )
    })
  }, [logger, navigation, utils])

  // ServerStatusProvider fetches a new status on each return to the foreground
  useEffect(() => {
    void runSystemChecks([new ServerClockSkewSystemCheck(getClockReading(serverStatus), navigation, utils)], logger)
  }, [serverStatus, logger, navigation, utils])
}
