import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'
import { useEnterNonBcscFlow } from './useEnterNonBcscFlow'

/**
 * Handlers for the screen shown when the backend says the scanned card is not a BC Services Card.
 */
export const useUnknownCardTypeViewModel = (
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.UnknownCardType>
) => {
  const { enterNonBcscFlow, isEntering } = useEnterNonBcscFlow(navigation, '[UnknownCardType]')

  /**
   * Enters the non-BCSC flow at its explanation screen, so the two-ID requirement is explained before
   * the ID list. Back returns to IdentitySelection, not the scanner.
   */
  const handleContinue = useCallback(
    () =>
      enterNonBcscFlow(
        [{ name: BCSCScreens.DualIdentificationRequired }],
        'User chose to continue without a BC Services Card'
      ),
    [enterNonBcscFlow]
  )

  /** Returns to the scanner, dropping this screen so back from the scanner can't reach it. */
  const handleScanServicesCard = useCallback(() => {
    navigation.goBack()
  }, [navigation])

  return { handleContinue, handleScanServicesCard, isEntering }
}
