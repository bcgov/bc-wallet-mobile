import { getBCSCAppStoreUrl, openLink } from '@/utils/links'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'
import { SystemModal } from './components/SystemModal'

export const MandatoryUpdate = (): React.ReactElement => {
  const { t } = useTranslation()

  const platformStore = Platform.OS === 'ios' ? 'App Store' : 'Google Play'

  return (
    <SystemModal
      iconName="system-update"
      headerText={t('BCSC.Modals.MandatoryUpdate.Header')}
      contentText={[
        t('BCSC.Modals.MandatoryUpdate.ContentA'),
        t('BCSC.Modals.MandatoryUpdate.ContentB', { platformStore }),
      ]}
      buttonText={t('BCSC.Modals.MandatoryUpdate.UpdateButton', { platformStore })}
      onButtonPress={() => openLink(getBCSCAppStoreUrl())}
    />
  )
}
