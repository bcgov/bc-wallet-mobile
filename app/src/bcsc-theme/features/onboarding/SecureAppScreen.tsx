import { SecurityMethodSelector } from '@/bcsc-theme/features/auth/components/SecurityMethodSelector'
import { useBCSCApiClient } from '@/bcsc-theme/hooks/useBCSCApiClient'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { SecurityMethod } from '@/bcsc-theme/state/app-security/security-method'
import { useAppSecurity } from '@/bcsc-theme/state/app-security/useAppSecurity'
import { BCSCOnboardingStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { toAppError } from '@/bcsc-theme/utils/native-error-map'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { TOKENS, useServices } from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { setupDeviceSecurity } from 'react-native-bcsc-core'

interface SecureAppScreenProps {
  navigation: StackNavigationProp<BCSCOnboardingStackParams, BCSCScreens.OnboardingSecureApp>
}

export const SecureAppScreen = ({ navigation }: SecureAppScreenProps): React.ReactElement => {
  const { t } = useTranslation()
  const { handleSuccessfulAuth } = useSecureActions()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const client = useBCSCApiClient()
  const { createAccount } = useAccount()
  const { updateSecurityMethod } = useAppSecurity()

  const handleDeviceAuthPress = useCallback(async () => {
    try {
      // IMPORTANT: Account must exist before setting up device security. A new account has no client ID
      // until the device registers; an existing account is kept as is.
      const created = await createAccount({
        issuer: client.endpoints.issuer,
        getSecurityMethod: () => SecurityMethod.DeviceAuth,
      })

      const { success, walletKey } = await setupDeviceSecurity()
      if (success) {
        if (!created) {
          await updateSecurityMethod(SecurityMethod.DeviceAuth)
        }

        await handleSuccessfulAuth(walletKey)
        logger.info('Device security setup completed successfully')
      } else {
        logger.error('Device security setup failed')
      }
    } catch (error) {
      const appError = toAppError(error, ErrorRegistry.DEVICE_AUTHORIZATION_ERROR)
      logger.error(`Error completing device security setup: ${appError.technicalMessage ?? appError.message}`)
    }
  }, [client.endpoints.issuer, createAccount, updateSecurityMethod, handleSuccessfulAuth, logger])

  const handlePINPress = useCallback(() => {
    navigation.navigate(BCSCScreens.OnboardingCreatePIN)
  }, [navigation])

  return (
    <SecurityMethodSelector
      onDeviceAuthPress={handleDeviceAuthPress}
      onPINPress={handlePINPress}
      deviceAuthPrompt={t('BCSC.Security.AuthenticateToSecure')}
    />
  )
}
