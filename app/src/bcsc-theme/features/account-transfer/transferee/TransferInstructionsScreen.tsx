import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { useRateLimitWait } from '@/bcsc-theme/state/rate-limit/useRateLimitWait'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { HelpCentreUrl } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import AddDeviceScanQr from '@assets/img/add-device-scan-qr.svg'
import { Button, ButtonType, ScreenWrapper, testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { View } from 'react-native'
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated'
import TransferScanLockoutContent from './TransferScanLockoutContent'

const STEP_KEYS = [
  'BCSC.TransferInstructions.Step1',
  'BCSC.TransferInstructions.Step2',
  'BCSC.TransferInstructions.Step3',
  'BCSC.TransferInstructions.Step4',
] as const

const TRANSITION_IN_DURATION = 200

const TransferInstructionsScreen: React.FC = () => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()

  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  const wait = useRateLimitWait(RateLimitedAction.QRTransfer)
  const isWaiting = wait.type === RateLimitWaitType.Waiting
  const fadeIn = FadeIn.duration(TRANSITION_IN_DURATION)

  const handleOpenHelp = useCallback(
    (url: HelpCentreUrl, title: string) => {
      navigation.navigate(BCSCScreens.VerifyWebView, { url, title })
    },
    [navigation]
  )

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.TransferInstructions.ScanQRCode')}
        accessibilityLabel={t('BCSC.TransferInstructions.ScanQRCode')}
        testID={testIdWithKey(TestIds.verify.transferInstructions.scanQrCode)}
        onPress={() => {
          navigation.navigate(BCSCScreens.TransferAccountQRScan)
        }}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      padded={false}
      controls={isWaiting ? undefined : controls}
      scrollViewContainerStyle={{ padding: Spacing.lg }}
    >
      {/* Fades only when the content swaps on screen, such as a wait ending; opening the screen shows it at once */}
      <LayoutAnimationConfig skipEntering>
        {isWaiting ? (
          <Animated.View key={'rateLimited'} entering={fadeIn} style={{ gap: Spacing.md }}>
            <TransferScanLockoutContent minutes={wait.minutes} onOpenHelp={handleOpenHelp} />
          </Animated.View>
        ) : (
          <Animated.View key={'instructions'} entering={fadeIn} style={{ gap: Spacing.sm }}>
            <AddDeviceScanQr width="100%" height={207} />
            <ThemedText variant={'headingThree'}>{t('BCSC.TransferInstructions.Title')}</ThemedText>
            <Steps />
          </Animated.View>
        )}
      </LayoutAnimationConfig>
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
