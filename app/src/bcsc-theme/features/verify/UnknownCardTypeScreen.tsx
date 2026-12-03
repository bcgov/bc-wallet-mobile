import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  useAnimatedComponents,
  useTheme,
} from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet } from 'react-native'
import { ControlContainer } from '../../components/ControlContainer'
import { useUnknownCardTypeViewModel } from './useUnknownCardTypeViewModel'

type UnknownCardTypeScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.UnknownCardType>
}

const UnknownCardTypeScreen = ({ navigation }: UnknownCardTypeScreenProps) => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const { ButtonLoading } = useAnimatedComponents()
  const { handleContinue, handleScanServicesCard, isEntering } = useUnknownCardTypeViewModel(navigation)

  const styles = StyleSheet.create({
    pageHeaderContainer: {
      marginTop: Spacing.md,
      paddingTop: Spacing.md,
      paddingHorizontal: Spacing.lg,
      paddingBottom: Spacing.xxl,
      gap: Spacing.sm,
    },
  })

  const controls = (
    <ControlContainer>
      <Button
        title={t('BCSC.UnknownCardType.Continue')}
        buttonType={ButtonType.Primary}
        onPress={handleContinue}
        testID={testIdWithKey(TestIds.verify.unknownCardType.continueWithoutBcsc)}
        accessibilityLabel={t('BCSC.UnknownCardType.Continue')}
        disabled={isEntering}
      >
        {isEntering && <ButtonLoading />}
      </Button>
      <Button
        title={t('BCSC.UnknownCardType.ScanBCSC')}
        buttonType={ButtonType.Secondary}
        onPress={handleScanServicesCard}
        testID={testIdWithKey(TestIds.verify.unknownCardType.scanBcsc)}
        accessibilityLabel={t('BCSC.UnknownCardType.ScanBCSC')}
        disabled={isEntering}
      />
    </ControlContainer>
  )

  // Unpadded so the ControlContainer reaches the screen edges; the content sets its own padding.
  return (
    <ScreenWrapper padded={false} scrollViewContainerStyle={styles.pageHeaderContainer} controls={controls}>
      <ThemedText variant="headingThree">{t('BCSC.UnknownCardType.Heading')}</ThemedText>
      <ThemedText>{t('BCSC.UnknownCardType.Description')}</ThemedText>
    </ScreenWrapper>
  )
}

export default UnknownCardTypeScreen
