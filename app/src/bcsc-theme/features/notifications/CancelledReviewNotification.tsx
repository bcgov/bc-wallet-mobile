import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { useTheme } from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import NotificationActionCard from './NotificationActionCard'

const CancelledReviewNotification = () => {
  const { ColorPalette } = useTheme()
  const { t } = useTranslation()
  const navigation = useNavigation<StackNavigationProp<BCSCMainStackParams>>()
  const { verificationRequestStatusMessage: agentReason } = useVerificationRequest()

  return (
    <NotificationActionCard
      title={t('Notification.CancelledReview.Title')}
      description={t('Notification.CancelledReview.Description')}
      buttonTitle={t('Notification.CancelledReview.ButtonTitle')}
      icon="information"
      hideIconCircle={true}
      iconColor={ColorPalette.brand.primary}
      requiresServerStatus
      onPress={() => navigation.navigate(BCSCScreens.MainCancelledReview, { agentReason })}
    />
  )
}

export default CancelledReviewNotification
