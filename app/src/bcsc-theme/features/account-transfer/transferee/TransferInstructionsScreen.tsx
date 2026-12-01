import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { useRateLimitWait } from '@/bcsc-theme/state/rate-limit/useRateLimitWait'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { TestIds } from '@/test-ids/registry'
import AddDeviceScanQr from '@assets/img/add-device-scan-qr.svg'
import { Button, ButtonType, ScreenWrapper, testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { View } from 'react-native'

const STEP_KEYS = [
  'BCSC.TransferInstructions.Step1',
  'BCSC.TransferInstructions.Step2',
  'BCSC.TransferInstructions.Step3',
  'BCSC.TransferInstructions.Step4',
] as const

const TransferInstructionsScreen: React.FC = () => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()

  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  const wait = useRateLimitWait(RateLimitedAction.QRTransfer)
  const isWaiting = wait.type === RateLimitWaitType.Waiting

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.TransferInstructions.ScanQRCode')}
        accessibilityLabel={t('BCSC.TransferInstructions.ScanQRCode')}
        testID={testIdWithKey(TestIds.verify.transferInstructions.scanQrCode)}
        disabled={isWaiting}
        onPress={() => {
          navigation.navigate(BCSCScreens.TransferAccountQRScan)
        }}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      padded={false}
      controls={controls}
      scrollViewContainerStyle={{ padding: Spacing.lg, gap: Spacing.sm }}
    >
      <AddDeviceScanQr width="100%" height={207} />
      {isWaiting ? (
        <>
          <ThemedText variant={'headingThree'}>{t('BCSC.TransferInstructions.RateLimitedTitle')}</ThemedText>
          <ThemedText
            accessibilityLiveRegion={'polite'}
            testID={testIdWithKey(TestIds.verify.transferInstructions.rateLimited)}
          >
            {t('BCSC.TransferInstructions.RateLimited', { count: wait.minutes })}
          </ThemedText>
        </>
      ) : (
        <>
          <ThemedText variant={'headingThree'}>{t('BCSC.TransferInstructions.Title')}</ThemedText>
          <Steps />
        </>
      )}
    </ScreenWrapper>
  )
}

const Steps = () => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()

  return (
    <>
      {STEP_KEYS.map((stepKey, index) => (
        // Numbered list with a hanging indent: the number sits in a gutter and the wrapped
        // step text aligns to the right of it.
        <View key={stepKey} style={{ flexDirection: 'row', gap: Spacing.sm }}>
          <ThemedText variant={'bold'}>{`${index + 1}.`}</ThemedText>
          <ThemedText style={{ flex: 1 }}>
            <Trans i18nKey={stepKey} components={{ b: <ThemedText variant={'bold'} /> }} t={t} />
          </ThemedText>
        </View>
      ))}
    </>
  )
}

export default TransferInstructionsScreen
