import { HelpCentreUrl } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import React from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { View } from 'react-native'

type TransferScanLockoutContentProps = {
  minutes: number
  onOpenHelp: (url: HelpCentreUrl, title: string) => void
}

const TransferScanLockoutContent = ({ minutes, onOpenHelp }: TransferScanLockoutContentProps) => {
  const { ColorPalette } = useTheme()
  const { t } = useTranslation()

  const helpLink = (url: HelpCentreUrl, title: string, testID: string) => (
    <ThemedText
      style={{ color: ColorPalette.brand.link }}
      accessibilityRole={'link'}
      testID={testIdWithKey(testID)}
      onPress={() => onOpenHelp(url, title)}
    />
  )

  return (
    <>
      <ThemedText variant={'headingThree'}>{t('BCSC.TransferInstructions.RateLimitedTitle')}</ThemedText>
      <ThemedText>{t('BCSC.TransferInstructions.RateLimited')}</ThemedText>
      <View accessible accessibilityLiveRegion={'polite'}>
        <ThemedText variant={'bold'}>{t('BCSC.TransferInstructions.RateLimitedTryAgainIn')}</ThemedText>
        <ThemedText variant={'bold'} testID={testIdWithKey(TestIds.shared.transferScanLockout.message)}>
          {t('BCSC.TransferInstructions.RateLimitedMinutes', { count: minutes })}
        </ThemedText>
      </View>
      <ThemedText>{t('BCSC.TransferInstructions.RateLimitedCheckQRCode')}</ThemedText>
      <ThemedText>
        <Trans
          i18nKey={'BCSC.TransferInstructions.RateLimitedHelp'}
          components={{
            quickSetup: helpLink(
              HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES,
              t('HelpCentre.Title'),
              TestIds.shared.transferScanLockout.quickSetupHelp
            ),
            contactUs: helpLink(
              HelpCentreUrl.CONTACT_US,
              t('BCSC.Screens.ContactUs'),
              TestIds.shared.transferScanLockout.contactUs
            ),
          }}
          t={t}
        />
      </ThemedText>
    </>
  )
}

export default TransferScanLockoutContent
