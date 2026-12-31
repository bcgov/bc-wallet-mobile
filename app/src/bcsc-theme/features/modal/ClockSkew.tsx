import BulletPointWithText from '@/components/BulletPointWithText'
import { ThemedText, useTheme } from '@bifold/core'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { SystemModal } from './components/SystemModal'
import { useClockSkewViewModel } from './useClockSkewViewModel'

/**
 * Blocks the app while the device clock is too far off the server's. The clock check closes it once the
 * clock is back in sync, when the user returns from Settings.
 */
export const ClockSkew = (): React.ReactElement => {
  const { t } = useTranslation()
  const { Spacing, ColorPalette } = useTheme()
  const { handleOpenSettings } = useClockSkewViewModel()

  const styles = StyleSheet.create({
    group: {
      gap: Spacing.sm,
    },
    timeZoneBox: {
      gap: Spacing.sm,
      padding: Spacing.md,
      borderRadius: Spacing.sm,
      backgroundColor: ColorPalette.brand.modalSecondaryBackground,
    },
  })

  return (
    <SystemModal
      headerText={t('BCSC.Modals.ClockSkew.Header')}
      contentText={[t('BCSC.Modals.ClockSkew.Content')]}
      buttonText={t('BCSC.Modals.ClockSkew.OpenSettingsButton')}
      onButtonPress={handleOpenSettings}
    >
      <View style={styles.group}>
        <ThemedText>{t('BCSC.Modals.ClockSkew.StepsHeader')}</ThemedText>
        <BulletPointWithText translationKey="BCSC.Modals.ClockSkew.OpenSettingsStep" />
        <BulletPointWithText translationKey="BCSC.Modals.ClockSkew.AutomaticTimeStep" />
      </View>
      <View style={styles.timeZoneBox}>
        <ThemedText variant="bold">{t('BCSC.Modals.ClockSkew.TimeZoneHeader')}</ThemedText>
        <BulletPointWithText translationKey="BCSC.Modals.ClockSkew.AutomaticTimeZoneStep" />
        <BulletPointWithText translationKey="BCSC.Modals.ClockSkew.ChooseTimeZoneStep" />
        <BulletPointWithText translationKey="BCSC.Modals.ClockSkew.TimeOffsetStep" />
        <ThemedText variant="caption">{t('BCSC.Modals.ClockSkew.TimeZoneHint')}</ThemedText>
      </View>
    </SystemModal>
  )
}
