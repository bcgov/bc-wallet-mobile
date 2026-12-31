import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { TestIds } from '@/test-ids/registry'
import { Button, ButtonType, ScreenWrapper, testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import { CommonActions, RouteProp } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import ServicePeriodList from './components/ServicePeriodList'

type CallBusyOrClosedScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.CallBusyOrClosed>
  route: RouteProp<BCSCVerifyStackParams, BCSCScreens.CallBusyOrClosed>
}

const CallBusyOrClosedScreen = ({ navigation, route }: CallBusyOrClosedScreenProps) => {
  const { Spacing } = useTheme()
  const { t } = useTranslation()
  const { deviceCodeExpiresAt } = useDeviceCodes()
  const { busy, formattedHours } = route.params

  const onPressSendVideo = () => {
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [{ name: BCSCScreens.VerificationMethodSelection }],
      })
    )
  }

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        testID={testIdWithKey(TestIds.verify.callBusyOrClosed.sendVideo)}
        accessibilityLabel={t('BCSC.VideoCall.CallBusyOrClosed.SendVideoInstead')}
        title={t('BCSC.VideoCall.CallBusyOrClosed.SendVideoInstead')}
        onPress={onPressSendVideo}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper padded={false} controls={controls} scrollViewContainerStyle={{ padding: Spacing.lg }}>
      <ThemedText
        variant={'headingThree'}
        style={{ marginBottom: Spacing.lg }}
        testID={testIdWithKey(TestIds.verify.callBusyOrClosed.callStatusTitle)}
      >
        {busy ? t('BCSC.VideoCall.CallBusyOrClosed.AllAgentsBusy') : t('BCSC.VideoCall.CallBusyOrClosed.CallUsLater')}
      </ThemedText>

      <ThemedText style={{ marginBottom: Spacing.lg }}>
        {busy
          ? t('BCSC.VideoCall.CallBusyOrClosed.AllAgentsBusyMessage')
          : t('BCSC.VideoCall.CallBusyOrClosed.CurrentlyClosedMessage')}
      </ThemedText>

      <ThemedText
        variant={'headingFour'}
        style={{ marginBottom: Spacing.sm }}
        testID={testIdWithKey(TestIds.verify.callBusyOrClosed.hoursOfServiceTitle)}
      >
        {t('BCSC.VideoCall.CallBusyOrClosed.HoursOfService')}
      </ThemedText>
      <View style={{ marginBottom: Spacing.md }}>
        <ServicePeriodList items={formattedHours} />
      </View>

      <ThemedText
        variant={'headingFour'}
        style={{ marginTop: Spacing.md }}
        testID={testIdWithKey(TestIds.verify.callBusyOrClosed.reminderTitle)}
      >
        {t('BCSC.VideoCall.CallBusyOrClosed.Reminder')}
      </ThemedText>
      <ThemedText>
        {t('BCSC.VideoCall.CallBusyOrClosed.AddCardAgainReminder', {
          date: deviceCodeExpiresAt?.toLocaleString(t('BCSC.LocaleStringFormat'), {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          }),
        })}
      </ThemedText>
    </ScreenWrapper>
  )
}

export default CallBusyOrClosedScreen
