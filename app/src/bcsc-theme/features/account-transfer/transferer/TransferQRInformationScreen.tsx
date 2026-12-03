import useApi from '@/bcsc-theme/api/hooks/useApi'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { useAlerts } from '@/hooks/useAlerts'
import { TestIds } from '@/test-ids/registry'
import AddDeviceScanQr from '@assets/img/add-device-scan-qr.svg'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useAnimatedComponents,
  useServices,
  useTheme,
} from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet } from 'react-native'

const TransferQRInformationScreen: React.FC = () => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()

  const navigation = useNavigation<StackNavigationProp<BCSCMainStackParams>>()
  const { deviceAttestation } = useApi()
  const { accountTransferUnavailableAlert } = useAlerts(navigation)
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { ButtonLoading } = useAnimatedComponents()
  const [isLoading, setIsLoading] = useState(false)

  // IAS rejects transfers approved by a suspended or deactivated mobile card, so check before showing a QR code
  const onGetQRCode = useCallback(async () => {
    setIsLoading(true)
    let isActive = true
    try {
      isActive = await deviceAttestation.isDeviceActive()
    } catch (error) {
      // Let the transfer proceed; IAS still enforces the rule when the new device submits the attestation
      logger.error('[TransferQRInformationScreen] Failed to check mobile card status', error as Error)
    } finally {
      setIsLoading(false)
    }

    // The user may have left (e.g. header back) while the check was pending
    if (!navigation.isFocused()) {
      return
    }

    if (!isActive) {
      logger.warn('[TransferQRInformationScreen] Mobile card is not active, account transfer unavailable')
      accountTransferUnavailableAlert()
      return
    }
    navigation.navigate(BCSCScreens.TransferAccountQRDisplay)
  }, [deviceAttestation, logger, accountTransferUnavailableAlert, navigation])

  const styles = StyleSheet.create({
    contentContainer: {
      padding: Spacing.lg,
      gap: Spacing.md,
    },
  })

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.TransferQRInformation.GetQRCode')}
        onPress={onGetQRCode}
        testID={testIdWithKey(TestIds.main.transfer.getQrCode)}
        disabled={isLoading}
      >
        {isLoading && <ButtonLoading />}
      </Button>
    </ControlContainer>
  )
  return (
    <ScreenWrapper controls={controls} padded={false} scrollViewContainerStyle={styles.contentContainer}>
      <AddDeviceScanQr width="100%" height={207} />
      <ThemedText variant={'headingThree'}>{t('BCSC.TransferQRInformation.Title')}</ThemedText>
      <ThemedText>{t('BCSC.TransferQRInformation.Instructions')}</ThemedText>
      <ThemedText>{t('BCSC.TransferQRInformation.Warning')}</ThemedText>
    </ScreenWrapper>
  )
}

export default TransferQRInformationScreen
