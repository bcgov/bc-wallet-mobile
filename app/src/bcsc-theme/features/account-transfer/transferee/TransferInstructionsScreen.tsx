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
import React from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { View } from 'react-native'
import Animated, { FadeIn, LayoutAnimationConfig } from 'react-native-reanimated'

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
    <ScreenWrapper padded={false} controls={controls} scrollViewContainerStyle={{ padding: Spacing.lg }}>
      {/* Fades only when the content swaps on screen, such as a wait ending; opening the screen shows it at once */}
      <LayoutAnimationConfig skipEntering>
        {isWaiting ? (
          <Animated.View key={'rateLimited'} entering={fadeIn} style={{ gap: Spacing.md }}>
            <RateLimited minutes={wait.minutes} />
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

const RateLimited = ({ minutes }: { minutes: number }) => {
  const { ColorPalette } = useTheme()
  const { t } = useTranslation()
  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()

  const helpLink = (url: HelpCentreUrl, title: string, testID: string) => (
    <ThemedText
      style={{ color: ColorPalette.brand.link }}
      accessibilityRole={'link'}
      testID={testIdWithKey(testID)}
      onPress={() => navigation.navigate(BCSCScreens.VerifyWebView, { url, title })}
    />
  )

  return (
    <>
      <ThemedText variant={'headingThree'}>{t('BCSC.TransferInstructions.RateLimitedTitle')}</ThemedText>
      <ThemedText>{t('BCSC.TransferInstructions.RateLimited')}</ThemedText>
      <View accessible accessibilityLiveRegion={'polite'}>
        <ThemedText variant={'bold'}>{t('BCSC.TransferInstructions.RateLimitedTryAgainIn')}</ThemedText>
        <ThemedText variant={'bold'} testID={testIdWithKey(TestIds.verify.transferInstructions.rateLimited)}>
          {t('BCSC.TransferInstructions.RateLimitedMinutes', { count: minutes })}
        </ThemedText>
      </View>
      <ThemedText>{t('BCSC.TransferInstructions.RateLimitedCheckQRCode')}</ThemedText>
      <ThemedText>
        <Trans
          i18nKey={'BCSC.TransferInstructions.RateLimitedHelp'}
          components={{
            computerLogin: helpLink(
              HelpCentreUrl.COMPUTER_LOGIN,
              t('HelpCentre.Title'),
              TestIds.verify.transferInstructions.computerLoginHelp
            ),
            contactUs: helpLink(
              HelpCentreUrl.CONTACT_US,
              t('BCSC.Screens.ContactUs'),
              TestIds.verify.transferInstructions.contactUs
            ),
          }}
          t={t}
        />
      </ThemedText>
    </>
  )
}

export default TransferInstructionsScreen
