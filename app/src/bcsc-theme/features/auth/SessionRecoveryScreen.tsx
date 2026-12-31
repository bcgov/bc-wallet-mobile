import { useFactoryReset } from '@/bcsc-theme/api/hooks/useFactoryReset'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useAlerts } from '@/hooks/useAlerts'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useTheme,
} from '@bifold/core'
import { NavigationProp, ParamListBase, useNavigation } from '@react-navigation/core'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useLoadingScreen } from '../../contexts/BCSCLoadingContext'

/**
 * Shown when an account can't be used with what the phone still holds: its session tokens can't be read, or its
 * registration is lost. In the second case the app may still be locked.
 */
export const SessionRecoveryScreen = (): React.ReactElement => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  const factoryReset = useFactoryReset()
  const { factoryResetAlert } = useAlerts(navigation)
  const loadingScreen = useLoadingScreen()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  const onPressPrimaryAction = useCallback(async () => {
    const stopLoading = loadingScreen.startLoading(t('BCSC.SessionRecovery.Resetting'))
    try {
      const result = await factoryReset()
      if (!result.success) {
        logger.error('[SessionRecovery] Factory reset failed during lost-session recovery', result.error)
        factoryResetAlert(result.error)
      }
    } finally {
      stopLoading()
    }
  }, [loadingScreen, t, factoryReset, factoryResetAlert, logger])

  const controls = (
    <ControlContainer>
      <Button
        title={t('BCSC.SessionRecovery.PrimaryAction')}
        buttonType={ButtonType.Primary}
        testID={testIdWithKey(TestIds.auth.sessionRecovery.reset)}
        accessibilityLabel={t('BCSC.SessionRecovery.PrimaryAction')}
        onPress={onPressPrimaryAction}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      padded={false}
      controls={controls}
      scrollViewContainerStyle={{ gap: Spacing.md, padding: Spacing.lg }}
    >
      <ThemedText variant="headingThree">{t('BCSC.SessionRecovery.Header')}</ThemedText>
      <ThemedText>{t('BCSC.SessionRecovery.Body')}</ThemedText>
      <ThemedText>{t('BCSC.SessionRecovery.BodyAction')}</ThemedText>
    </ScreenWrapper>
  )
}

export default SessionRecoveryScreen
