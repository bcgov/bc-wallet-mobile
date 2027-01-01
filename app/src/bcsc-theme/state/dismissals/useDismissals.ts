import { BCSCBanner } from '@/bcsc-theme/types/banners'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { BannerDismissal } from './banner-dismissal'
import { selectBannerDismissal, selectDismissedBanners, selectThirdPartyKeyboardWarningShown } from './selectors'

/**
 * Which one-time warnings and banners the user has already seen or dismissed, and how screens record it.
 *
 * `isBannerDismissed` changes identity when a dismissal is recorded or cleared, not when one ends: call it with
 * the current time on each read.
 *
 * @returns Whether the third-party keyboard warning was shown, and a write to record it; `isBannerDismissed`
 *   (`now` in milliseconds since the epoch) and `recordBannerDismissal`, which dismisses from the current time.
 */
export const useDismissals = () => {
  const [store, dispatch] = useStore<BCState>()
  const thirdPartyKeyboardWarningShown = selectThirdPartyKeyboardWarningShown(store)
  const dismissedBanners = selectDismissedBanners(store)

  const recordThirdPartyKeyboardWarningShown = useCallback(() => {
    dispatch({ type: BCDispatchAction.DISMISSED_THIRD_PARTY_KEYBOARD_ALERT, payload: [true] })
  }, [dispatch])

  const isBannerDismissed = useCallback(
    (bannerId: BCSCBanner, now: number) =>
      selectBannerDismissal(dismissedBanners, bannerId, now) === BannerDismissal.Dismissed,
    [dismissedBanners]
  )

  const recordBannerDismissal = useCallback(
    (bannerId: BCSCBanner) => {
      dispatch({ type: BCDispatchAction.DISMISS_BANNER, payload: [{ bannerId }] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({
      thirdPartyKeyboardWarningShown,
      recordThirdPartyKeyboardWarningShown,
      isBannerDismissed,
      recordBannerDismissal,
    }),
    [thirdPartyKeyboardWarningShown, recordThirdPartyKeyboardWarningShown, isBannerDismissed, recordBannerDismissal]
  )
}
