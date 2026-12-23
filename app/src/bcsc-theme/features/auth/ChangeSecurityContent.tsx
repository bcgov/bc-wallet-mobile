import { SecurityMethodSelector } from '@/bcsc-theme/features/auth/components/SecurityMethodSelector'
import { useWalletService } from '@/bcsc-theme/services/hooks/useWalletService'
import { SecurityMethod } from '@/bcsc-theme/state/app-security/security-method'
import { useAppSecurity } from '@/bcsc-theme/state/app-security/useAppSecurity'
import { toAppError } from '@/bcsc-theme/utils/native-error-map'
import { useErrorAlert } from '@/contexts/ErrorAlertContext'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { TOKENS, useServices } from '@bifold/core'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { setupDeviceSecurity } from 'react-native-bcsc-core'

export interface ChangeSecurityContentProps {
  onDeviceAuthSuccess: () => void
  onPINPress: () => void
}

export const ChangeSecurityContent = ({ onDeviceAuthSuccess, onPINPress }: ChangeSecurityContentProps) => {
  const { t } = useTranslation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { emitAlert } = useErrorAlert()
  const { securityMethod, updateSecurityMethod } = useAppSecurity()
  // Unlock loaded the method, so the marker shows on the first render and follows a switch the PIN screen
  // finishes after the user came back here
  const currentMethod = securityMethod ?? null
  const walletService = useWalletService()

  const handleDeviceAuthPress = useCallback(async () => {
    try {
      // In settings context, account already exists, so setupDeviceSecurity should work
      const { success, walletKey } = await setupDeviceSecurity()
      if (!success) {
        logger.error('Device security setup failed')
        emitAlert(t('BCSC.Settings.AppSecurity.ErrorTitle'), t('BCSC.Settings.AppSecurity.SetupFailedMessage'))
        return
      }

      await updateSecurityMethod(SecurityMethod.DeviceAuth)
      logger.info('Successfully switched to device authentication')

      await walletService.rotateWalletKey(walletKey)

      onDeviceAuthSuccess()
    } catch (err) {
      const appError = toAppError(err, ErrorRegistry.DEVICE_AUTHORIZATION_ERROR)
      logger.error(`Error setting account security method: ${appError.technicalMessage ?? appError.message}`)
      emitAlert(t('BCSC.Settings.AppSecurity.ErrorTitle'), t('BCSC.Settings.AppSecurity.SetupFailedMessage'))
    }
  }, [logger, walletService, onDeviceAuthSuccess, emitAlert, t, updateSecurityMethod])

  return (
    <SecurityMethodSelector
      onDeviceAuthPress={handleDeviceAuthPress}
      onPINPress={onPINPress}
      currentMethod={currentMethod}
      deviceAuthPrompt={t('BCSC.Settings.AppSecurity.AuthenticateToSwitch')}
    />
  )
}
