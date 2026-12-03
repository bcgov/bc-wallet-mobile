import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { TestIds } from '@/test-ids/registry'
import AddDeviceScanQr from '@assets/img/add-device-scan-qr.svg'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  useAnimatedComponents,
  useTheme,
} from '@bifold/core'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet } from 'react-native'
import { useTransferQRInformationViewModel } from './useTransferQRInformationViewModel'

const TransferQRInformationScreen: React.FC = () => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()
  const { ButtonLoading } = useAnimatedComponents()
  const { isLoading, handleGetQRCode } = useTransferQRInformationViewModel()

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
        onPress={handleGetQRCode}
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
