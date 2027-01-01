import { BCSCBanner } from '@/bcsc-theme/types/banners'
import { BCState, DismissedBanners } from '@/store'
import { BANNER_DISMISS_DURATION_MS, BannerDismissal } from './banner-dismissal'
import { selectBannerDismissal, selectThirdPartyKeyboardWarningShown } from './selectors'

// A banner that only exists for these tests, so changing a real banner's duration cannot break them
const TEST_BANNER = 'TestBanner' as BCSCBanner
const OTHER_BANNER = 'OtherTestBanner' as BCSCBanner
const DURATION_MS = 10_000

const setDuration = (duration: number) => {
  BANNER_DISMISS_DURATION_MS[TEST_BANNER] = duration
}

const buildDismissals = (dismissals: Record<string, { dismissedAt: number }>) => dismissals as DismissedBanners

describe('selectThirdPartyKeyboardWarningShown', () => {
  const buildState = (hasDismissedThirdPartyKeyboardAlert?: boolean) =>
    ({ bcsc: { hasDismissedThirdPartyKeyboardAlert } }) as unknown as BCState

  it('is false when nothing is recorded', () => {
    expect(selectThirdPartyKeyboardWarningShown(buildState())).toBe(false)
  })

  it('is true once the warning was recorded as shown', () => {
    expect(selectThirdPartyKeyboardWarningShown(buildState(true))).toBe(true)
  })
})

describe('selectBannerDismissal', () => {
  afterEach(() => {
    Reflect.deleteProperty(BANNER_DISMISS_DURATION_MS, TEST_BANNER)
  })

  it('returns NotDismissed when no dismissals are stored', () => {
    setDuration(DURATION_MS)

    expect(selectBannerDismissal(undefined, TEST_BANNER, 1000)).toBe(BannerDismissal.NotDismissed)
  })

  it('returns NotDismissed when only a different banner was dismissed', () => {
    setDuration(DURATION_MS)
    const dismissals = buildDismissals({ [OTHER_BANNER]: { dismissedAt: 500 } })

    expect(selectBannerDismissal(dismissals, TEST_BANNER, 1000)).toBe(BannerDismissal.NotDismissed)
  })

  it('returns NotDismissed for a banner that cannot be dismissed, even when a dismissal is stored', () => {
    setDuration(0)
    const dismissals = buildDismissals({ [TEST_BANNER]: { dismissedAt: 500 } })

    expect(selectBannerDismissal(dismissals, TEST_BANNER, 1000)).toBe(BannerDismissal.NotDismissed)
  })

  it('returns DismissalEnded when the stored dismissal time is not a number', () => {
    setDuration(DURATION_MS)
    const dismissals = buildDismissals({ [TEST_BANNER]: { dismissedAt: NaN } })

    expect(selectBannerDismissal(dismissals, TEST_BANNER, 1000)).toBe(BannerDismissal.DismissalEnded)
  })

  it('returns Dismissed while the dismissal duration is still running', () => {
    setDuration(DURATION_MS)
    const dismissals = buildDismissals({ [TEST_BANNER]: { dismissedAt: 500 } })

    expect(selectBannerDismissal(dismissals, TEST_BANNER, 500 + DURATION_MS - 1)).toBe(BannerDismissal.Dismissed)
  })

  it('returns DismissalEnded once the dismissal duration has ended', () => {
    setDuration(DURATION_MS)
    const dismissals = buildDismissals({ [TEST_BANNER]: { dismissedAt: 500 } })

    expect(selectBannerDismissal(dismissals, TEST_BANNER, 500 + DURATION_MS)).toBe(BannerDismissal.DismissalEnded)
  })
})
