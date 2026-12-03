import { ListButton } from '@/bcsc-theme/components/ListButton'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { ICON_SIZE } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import { a11yLabel } from '@/utils/accessibility'
import { Link, ScreenWrapper, testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, StyleSheet } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialIcons'
import { useCardScanningErrorViewModel } from './useCardScanningErrorViewModel'

type CardScanningErrorScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.CardScanningError>
}

type ActionButtonProps = {
  title: string
  onPress: () => void
  testID: string
  disabled?: boolean
  loading?: boolean
}

const ActionButton = ({ title, onPress, testID, disabled = false, loading = false }: ActionButtonProps) => {
  const { ColorPalette } = useTheme()

  return (
    <ListButton
      position="only"
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={a11yLabel(title)}
      testID={testIdWithKey(testID)}
    >
      <ThemedText style={[styles.actionTitle, { color: ColorPalette.brand.headerText }]}>{title}</ThemedText>
      {loading ? (
        <ActivityIndicator size="small" color={ColorPalette.brand.headerText} />
      ) : (
        <Icon name="arrow-forward-ios" size={ICON_SIZE} color={ColorPalette.brand.headerText} />
      )}
    </ListButton>
  )
}

const CardScanningErrorScreen = ({ navigation }: CardScanningErrorScreenProps) => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const { handleCheckCard, handleScanAgain, handleEnterManually, handleUseAnotherId, isEntering } =
    useCardScanningErrorViewModel(navigation)

  const themedStyles = StyleSheet.create({
    container: {
      marginTop: Spacing.md,
      paddingHorizontal: Spacing.lg,
      paddingBottom: Spacing.xxl,
      gap: Spacing.sm,
    },
    sectionLabel: {
      marginTop: Spacing.lg,
    },
  })

  return (
    <ScreenWrapper scrollViewContainerStyle={themedStyles.container}>
      <ThemedText variant="headingThree">{t('BCSC.CardScanningError.Heading')}</ThemedText>
      <ThemedText>
        {t('BCSC.CardScanningError.Description')}
        <Link linkText={t('BCSC.CardScanningError.CheckCardLink')} onPress={handleCheckCard} />
      </ThemedText>

      <ActionButton
        title={t('BCSC.CardScanningError.ScanAgain')}
        onPress={handleScanAgain}
        testID={TestIds.verify.cardScanningError.scanAgain}
        disabled={isEntering}
      />
      <ActionButton
        title={t('BCSC.CardScanningError.EnterManually')}
        onPress={handleEnterManually}
        testID={TestIds.verify.cardScanningError.enterManually}
        disabled={isEntering}
      />

      <ThemedText style={themedStyles.sectionLabel}>{t('BCSC.CardScanningError.ProblemsContinue')}</ThemedText>
      <ActionButton
        title={t('BCSC.CardScanningError.UseAnotherID')}
        onPress={handleUseAnotherId}
        testID={TestIds.verify.cardScanningError.useAnotherId}
        disabled={isEntering}
        loading={isEntering}
      />
    </ScreenWrapper>
  )
}

const styles = StyleSheet.create({
  actionTitle: {
    flex: 1,
    fontWeight: 'bold',
  },
})

export default CardScanningErrorScreen
