import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { Spacing } from '@/bcwallet-theme/theme'
import { TestIds } from '@/test-ids/registry'
import { BCSCScreens, BCSCVerifyStackParams } from '@bcsc-theme/types/navigators'
import { ScreenWrapper, testIdWithKey, ThemedText, usePreventDoublePress } from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, StyleSheet } from 'react-native'
import VerifyMethodActionButton from './components/VerifyMethodActionButton'
import ServicePeriodList from './live-call/components/ServicePeriodList'
import useVerificationMethodModel from './useVerificationMethodModel'

type VerificationMethodSelectionScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.VerificationMethodSelection>
}

const styles = StyleSheet.create({
  pageHeaderContainer: {
    marginTop: Spacing.md,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    alignItems: 'center',
    gap: Spacing.sm,
  },
})
const VerificationMethodSelectionScreen = ({ navigation }: VerificationMethodSelectionScreenProps) => {
  const { t } = useTranslation()

  const {
    handlePressSendVideo,
    handlePressLiveCall,
    sendVideoLoading,
    liveCallLoading,
    hoursLoading,
    verificationOptions,
    formattedHours,
  } = useVerificationMethodModel({ navigation })
  const { preventDoublePress } = usePreventDoublePress()

  const [primaryOption, ...remainingOptions] = verificationOptions

  const renderOption = (option: DeviceVerificationOption) => {
    if (option === DeviceVerificationOption.SEND_VIDEO) {
      return (
        <VerifyMethodActionButton
          key="send_video"
          title={t('BCSC.VerificationMethods.SendVideoTitle')}
          testIDKey={TestIds.verify.methodSelection.sendVideo}
          description={t('BCSC.VerificationMethods.SendVideoDescription')}
          icon={'video-outline'}
          onPress={preventDoublePress(handlePressSendVideo)}
          loading={sendVideoLoading}
          disabled={liveCallLoading}
        />
      )
    }

    if (option === DeviceVerificationOption.IN_PERSON) {
      return (
        <VerifyMethodActionButton
          key="in_person"
          title={t('BCSC.VerificationMethods.InPersonTitle')}
          testIDKey={TestIds.verify.methodSelection.inPerson}
          description={t('BCSC.VerificationMethods.InPersonDescription')}
          icon={'account-outline'}
          onPress={() => navigation.navigate(BCSCScreens.VerifyInPerson)}
          disabled={liveCallLoading || sendVideoLoading}
        />
      )
    }

    if (option === DeviceVerificationOption.LIVE_VIDEO_CALL) {
      return (
        <VerifyMethodActionButton
          key="video_call"
          title={t('BCSC.VerificationMethods.VideoCallTitle')}
          testIDKey={TestIds.verify.methodSelection.videoCall}
          description={t('BCSC.VerificationMethods.VideoCallDescription')}
          icon={'face-agent'}
          onPress={preventDoublePress(handlePressLiveCall)}
          loading={liveCallLoading}
          disabled={sendVideoLoading}
        />
      )
    }

    return null
  }

  return (
    <ScreenWrapper scrollViewContainerStyle={styles.pageHeaderContainer}>
      <ThemedText variant="headingFour">{t('BCSC.VerificationMethods.Title')}</ThemedText>
      <ThemedText style={{ marginVertical: Spacing.md }}>{t('BCSC.VerificationMethods.Subtitle')}</ThemedText>

      {renderOption(primaryOption)}
      {remainingOptions.map((option) => {
        return renderOption(option)
      })}

      <ThemedText
        variant={'headingFour'}
        style={{ marginTop: Spacing.md, alignSelf: 'stretch' }}
        testID={testIdWithKey(TestIds.verify.methodSelection.hoursOfService)}
      >
        {t('BCSC.VideoCall.CallBusyOrClosed.HoursOfService')}
      </ThemedText>
      {hoursLoading ? (
        <ActivityIndicator style={{ marginTop: Spacing.sm }} />
      ) : (
        <ServicePeriodList items={formattedHours ?? []} />
      )}
    </ScreenWrapper>
  )
}
export default VerificationMethodSelectionScreen
