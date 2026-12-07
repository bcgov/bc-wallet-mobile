import { ThemedText } from '@bifold/core'
import { Trans, useTranslation } from 'react-i18next'
import { SystemModal } from './components/SystemModal'
import { useClockSkewViewModel } from './useClockSkewViewModel'

/**
 * Blocks the app while the device clock is too far off the server's. The clock check closes it once the
 * clock is back in sync, when the user returns from Settings.
 */
export const ClockSkew = (): React.ReactElement => {
  const { t } = useTranslation()
  const { handleOpenSettings } = useClockSkewViewModel()

  return (
    <SystemModal
      headerText={t('BCSC.Modals.ClockSkew.Header')}
      contentText={[]}
      buttonText={t('BCSC.Modals.ClockSkew.OpenSettingsButton')}
      onButtonPress={handleOpenSettings}
    >
      <ThemedText>
        <Trans i18nKey="BCSC.Modals.ClockSkew.Content" components={{ b: <ThemedText variant="bold" /> }} t={t} />
      </ThemedText>
    </SystemModal>
  )
}
