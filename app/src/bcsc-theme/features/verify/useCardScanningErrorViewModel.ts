import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { popToThenPush } from '@/bcsc-theme/utils/pop-to-then-navigate'
import { HelpCentreUrl } from '@/constants'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useEnterNonBcscFlow } from './useEnterNonBcscFlow'

/**
 * Handlers for the screen shown when a card can't be read or matched: from the scanner after
 * repeated failures, or from Enter Birthdate when no card matches the serial and birthdate.
 */
export const useCardScanningErrorViewModel = (
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.CardScanningError>
) => {
  const { t } = useTranslation()
  const { enterNonBcscFlow, isEntering } = useEnterNonBcscFlow(navigation, '[CardScanningError]')

  const handleCheckCard = useCallback(() => {
    navigation.navigate(BCSCScreens.VerifyWebView, {
      title: t('BCSC.Screens.HelpCentre'),
      url: HelpCentreUrl.HELP_CHECK_BCSC,
    })
  }, [navigation, t])

  /** Returns to the scanner, which resets itself on focus. */
  const handleScanAgain = useCallback(
    () => popToThenPush(navigation, BCSCScreens.ScanSerial, [], { replaceCurrentIfMissing: true }),
    [navigation]
  )

  /** Opens manual entry above the scanner, so back from it returns to the scanner. */
  const handleEnterManually = useCallback(
    () =>
      popToThenPush(navigation, BCSCScreens.ScanSerial, [{ name: BCSCScreens.ManualSerial }], {
        replaceCurrentIfMissing: true,
      }),
    [navigation]
  )

  /** Enters the non-BCSC flow; back returns to IdentitySelection, not the scanner. */
  const handleUseAnotherId = useCallback(
    () => enterNonBcscFlow([{ name: BCSCScreens.DualIdentificationRequired }], 'User chose to try another card'),
    [enterNonBcscFlow]
  )

  return { handleCheckCard, handleScanAgain, handleEnterManually, handleUseAnotherId, isEntering }
}
