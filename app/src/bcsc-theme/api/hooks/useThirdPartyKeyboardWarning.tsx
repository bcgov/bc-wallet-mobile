import { useDismissals } from '@/bcsc-theme/state/dismissals/useDismissals'
import { useErrorAlert } from '@/contexts/ErrorAlertContext'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Keyboard, Platform } from 'react-native'
import { isThirdPartyKeyboardActive, openAndroidKeyboardSelector } from 'react-native-bcsc-core'

/**
 * The function responsible for showing the third party keyboard warning alert. Moved out of hook for testability.
 *
 * @param hasShownWarning - boolean to determine if this alert has been seen already
 * @param t - Translation text
 * @param emitAlert - Function that displays alert to user
 * @param recordWarningShown - Records that the user has seen the alert so it doesn't show again
 */
export const showThirdPartyKeyboardWarning = async (
  hasShownWarning: boolean,
  t: (key: string) => string,
  emitAlert: (title: string, description: string, options: any) => void,
  recordWarningShown: () => void
) => {
  // The user should only see this warning once
  if (hasShownWarning) {
    return
  }

  if (Platform.OS === 'android') {
    const isthirdPartyKeyboard = await isThirdPartyKeyboardActive()
    if (isthirdPartyKeyboard) {
      emitAlert(t('Alerts.ThirdPartyKeyboard.Title'), t('Alerts.ThirdPartyKeyboard.Description'), {
        actions: [
          {
            text: t('Alerts.ThirdPartyKeyboard.Action1'),
            style: 'cancel',
          },
          {
            text: t('Alerts.ThirdPartyKeyboard.Action2'),
            style: 'destructive',
            onPress: () => openAndroidKeyboardSelector(),
          },
        ],
      })
      recordWarningShown()
    }
  }
}

/**
 * Custom hook to show a warning when a third-party keyboard is detected on an android device.
 * This warning is only shown to the user once
 */
const useThirdPartyKeyboardWarning = () => {
  const { t } = useTranslation()
  const { emitAlert } = useErrorAlert()
  const { thirdPartyKeyboardWarningShown, recordThirdPartyKeyboardWarningShown } = useDismissals()

  useEffect(() => {
    const didShowListener = Keyboard.addListener('keyboardDidShow', () =>
      showThirdPartyKeyboardWarning(thirdPartyKeyboardWarningShown, t, emitAlert, recordThirdPartyKeyboardWarningShown)
    )
    return () => {
      didShowListener.remove()
    }
  }, [thirdPartyKeyboardWarningShown, t, emitAlert, recordThirdPartyKeyboardWarningShown])
}

export default useThirdPartyKeyboardWarning
