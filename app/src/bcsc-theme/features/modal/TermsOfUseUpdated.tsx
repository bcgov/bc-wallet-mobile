import { TermsOfUseResponseData } from '@/bcsc-theme/api/hooks/useConfigApi'
import { useOnboarding } from '@/bcsc-theme/state/onboarding/useOnboarding'
import { BCSCMainStackParams, BCSCModals, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { StackScreenProps } from '@react-navigation/stack'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { TermsOfUseContent } from '../onboarding/TermsOfUseContent'

// Registered in the main and verify stacks, so it may only navigate where both can. A union has only the
// routes they share; an intersection would allow one that a single stack registers
type TermsOfUseUpdatedParams = Pick<BCSCMainStackParams | BCSCVerifyStackParams, BCSCModals.TermsOfUseUpdated>

type TermsOfUseUpdatedProps = StackScreenProps<TermsOfUseUpdatedParams, BCSCModals.TermsOfUseUpdated>

/**
 * Blocking modal displayed when the server's Terms of Use version differs from the
 * version the user last accepted. The user must accept the updated terms to continue.
 *
 * @see `TermsOfUseSystemCheck.ts` for the system check that presents this modal.
 *
 * @returns The TermsOfUseUpdated component.
 */
export const TermsOfUseUpdated = ({ navigation }: TermsOfUseUpdatedProps): React.ReactElement => {
  const { t } = useTranslation()
  const { updateAcceptedTermsOfUseVersion } = useOnboarding()

  const handleAccept = useCallback(
    (termsOfUse: TermsOfUseResponseData) => {
      updateAcceptedTermsOfUseVersion(String(termsOfUse.version))

      // The system check opens this over a screen of its stack, so there is always one to return to
      navigation.goBack()
    },
    [updateAcceptedTermsOfUseVersion, navigation]
  )

  return <TermsOfUseContent onAccept={handleAccept} headerText={t('BCSC.Modals.TermsOfUseUpdated.Header')} />
}
