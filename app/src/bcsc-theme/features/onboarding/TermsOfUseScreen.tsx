import { TermsOfUseResponseData } from '@/bcsc-theme/api/hooks/useConfigApi'
import { useOnboarding } from '@/bcsc-theme/state/onboarding/useOnboarding'
import { BCSCOnboardingStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'
import { TermsOfUseContent } from './TermsOfUseContent'

interface TermsOfUseScreenProps {
  navigation: StackNavigationProp<BCSCOnboardingStackParams, BCSCScreens.OnboardingTermsOfUse>
}

export const TermsOfUseScreen = ({ navigation }: TermsOfUseScreenProps): React.ReactElement => {
  const { updateAcceptedTermsOfUseVersion } = useOnboarding()

  const handleAccept = useCallback(
    (termsOfUse: TermsOfUseResponseData) => {
      updateAcceptedTermsOfUseVersion(String(termsOfUse.version))

      // Analytics opt-in is next; that screen handles skipping the notifications step when
      // notification permission has already been granted.
      navigation.navigate(BCSCScreens.OnboardingOptInAnalytics)
    },
    [updateAcceptedTermsOfUseVersion, navigation]
  )

  return <TermsOfUseContent onAccept={handleAccept} />
}
