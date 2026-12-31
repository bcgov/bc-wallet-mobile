import { InternetStatusSystemCheck } from '@/services/system-checks/InternetStatusSystemCheck'
import { ServerClockSkewSystemCheck } from '@/services/system-checks/ServerClockSkewSystemCheck'
import { runSystemChecks, SystemCheckStrategy } from '@/services/system-checks/system-checks'
import { canShowSystemModal } from '@/services/system-checks/system-modal'
import { TOKENS, useServices, useStore } from '@bifold/core'
import NetInfo from '@react-native-community/netinfo'
import { useNavigation } from '@react-navigation/native'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { BCSCModals } from '../types/navigators'
import { useBCSCApiClientState } from './useBCSCApiClient'

/**
 * Runs the checks that raise a blocking system modal (no internet, device clock off) once on each phase stack.
 *
 * Those checks first run at startup, often while the root still shows its Loading route, which registers no
 * modals, and a phase change swaps out the stack a modal was on. Once per stack, so screens opened over a
 * modal (the help centre) don't bring it back.
 */
export const useSystemModalsOnPhaseStack = (): void => {
  const { t } = useTranslation()
  const [, dispatch] = useStore()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { client } = useBCSCApiClientState()
  const navigation = useNavigation()
  const checkedRouteKeyRef = useRef<string | undefined>(undefined)

  const utils = useMemo(() => ({ dispatch, translation: t, logger }), [dispatch, t, logger])

  useEffect(() => {
    return navigation.addListener('state', async () => {
      const state = navigation.getState()
      const phaseRouteKey = state?.routes[state.index ?? 0]?.key

      if (!phaseRouteKey || phaseRouteKey === checkedRouteKeyRef.current) {
        return
      }

      // Every phase stack registers both modals
      if (!canShowSystemModal(state, BCSCModals.InternetDisconnected)) {
        return
      }

      checkedRouteKeyRef.current = phaseRouteKey

      const { isConnected, isInternetReachable } = await NetInfo.fetch()
      const checks: SystemCheckStrategy[] = [
        new InternetStatusSystemCheck(isConnected, isInternetReachable, navigation, logger),
      ]
      if (client) {
        checks.push(new ServerClockSkewSystemCheck(client, navigation, utils))
      }

      await runSystemChecks(checks, logger)
    })
  }, [client, logger, navigation, utils])
}
