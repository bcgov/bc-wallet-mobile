import { useFactoryReset } from '@/bcsc-theme/api/hooks/useFactoryReset'
import { useDeveloperSettings } from '@/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { IASEnvironment } from '@/utils/environment'
import { TOKENS, useServices } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { setIssuer } from 'react-native-bcsc-core'

export const useSwitchEnvironment = () => {
  const { updateEnvironment } = useDeveloperSettings()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const factoryReset = useFactoryReset()

  const switchEnvironment = useCallback(
    async (environment: IASEnvironment): Promise<boolean> => {
      try {
        // hard factory reset, no state saved
        const result = await factoryReset()

        if (!result.success) {
          logger.error('[useSwitchEnvironment] Factory reset failed, environment not switched:', result.error)
          return false
        }

        const success = await setIssuer(environment.iasApiBaseUrl)

        if (!success) {
          logger.error('[useSwitchEnvironment] Failed to persist issuer, environment not switched')
          return false
        }

        // Update the analytics tracker with the new app ID for the selected environment
        Analytics.setAppId(environment.analyticsAppId)

        logger.info('[useSwitchEnvironment] persisting issuer:', {
          issuer: environment.iasApiBaseUrl,
          success,
        })

        updateEnvironment(environment)

        return true
      } catch (error) {
        logger.error('[useSwitchEnvironment] Error during factory reset for environment change:', error as Error)
        return false
      }
    },
    [updateEnvironment, factoryReset, logger]
  )

  return useMemo(() => switchEnvironment, [switchEnvironment])
}
