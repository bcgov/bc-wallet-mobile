import { TOKENS, useServices } from '@bifold/core'
import { useCallback } from 'react'
import { Linking, Platform } from 'react-native'

const ANDROID_DATE_SETTINGS_INTENT = 'android.settings.DATE_SETTINGS'

export const useClockSkewViewModel = () => {
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  const handleOpenSettings = useCallback(async () => {
    // iOS has no public link to its Date & Time settings
    if (Platform.OS === 'android') {
      try {
        await Linking.sendIntent(ANDROID_DATE_SETTINGS_INTENT)
        return
      } catch (error) {
        logger.error('[ClockSkew] Failed to open date and time settings', error as Error)
      }
    }

    try {
      await Linking.openSettings()
    } catch (error) {
      logger.error('[ClockSkew] Failed to open device settings', error as Error)
    }
  }, [logger])

  return { handleOpenSettings }
}
