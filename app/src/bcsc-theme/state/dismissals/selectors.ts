import { BCSCBanner } from '@/bcsc-theme/types/banners'
import { BCState, DismissedBanners } from '@/store'
import { BannerDismissal, getBannerDismissal } from './banner-dismissal'

export const selectThirdPartyKeyboardWarningShown = (state: BCState): boolean =>
  Boolean(state.bcsc.hasDismissedThirdPartyKeyboardAlert)

export const selectDismissedBanners = (state: BCState): DismissedBanners | undefined => state.bcsc.dismissedBanners

/**
 * Selects whether the user's dismissal of a banner still applies, from the recorded dismissals.
 * A banner with no recorded dismissal gives `BannerDismissal.NotDismissed`.
 *
 * @param dismissals - The recorded dismissals, see `selectDismissedBanners`. Undefined when none were recorded.
 * @param bannerId - The ID of the banner to check.
 * @param now - The current time in milliseconds since the epoch, used to determine whether the dismissal has ended.
 * @returns - Whether the dismissal applies, see `getBannerDismissal`. Only `Dismissed` hides the banner.
 */
export const selectBannerDismissal = (
  dismissals: DismissedBanners | undefined,
  bannerId: BCSCBanner,
  now: number
): BannerDismissal =>
  getBannerDismissal({
    now,
    bannerId,
    dismissedAt: dismissals?.[bannerId]?.dismissedAt ?? null,
  })
