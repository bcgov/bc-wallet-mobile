import { AppEventCode } from '@/events/appEventCode'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { TOKENS, useServices } from '@bifold/core'
import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Linking, Platform } from 'react-native'

const ANDROID_DATE_SETTINGS_INTENT = 'android.settings.DATE_SETTINGS'

export const useClockSkewViewModel = () => {
  const { t } = useTranslation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  // Tracked as the alert this screen replaced was, so the counts carry on
  useEffect(() => {
    Analytics.trackAlertDisplayEvent(AppEventCode.CLOCK_SKEW_ERROR)
  }, [])

  const handleOpenSettings = useCallback(async () => {
    Analytics.trackAlertActionEvent(AppEventCode.CLOCK_SKEW_ERROR, t('BCSC.Modals.ClockSkew.OpenSettingsButton'))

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
  }, [logger, t])

  return { handleOpenSettings }
}
