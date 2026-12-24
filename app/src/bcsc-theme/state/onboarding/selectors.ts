import { BCState } from '@/store'

/** What the user answered during onboarding. An app reset clears it all, and onboarding asks again. */
export interface OnboardingAnswers {
  /** Whether the user has continued past the intro. Until then, a returning user sees it before the unlock screen. */
  hasSeenOnboardingIntro: boolean
  /**
   * The Terms of Use version the user last accepted. Undefined when none was ever recorded, which is not the same as
   * an old version: the terms check records the current one for that user instead of asking them again.
   */
  acceptedTermsOfUseVersion?: string
  /** Also changed in Settings, but kept out of `usePreferences`: an app reset clears this, not preferences. */
  analyticsOptIn: boolean
}

/**
 * Reads the onboarding answers where no hook can run. Components read them through `useOnboarding`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved answers; an intro never recorded as seen reads as `false`.
 */
export const selectOnboarding = (state: BCState): OnboardingAnswers => {
  // eslint-disable-next-line sonarjs/deprecation -- the one place meant to read these fields
  const { hasSeenOnboardingIntro, acceptedTermsOfUseVersion, analyticsOptIn } = state.bcsc
  return { hasSeenOnboardingIntro: Boolean(hasSeenOnboardingIntro), acceptedTermsOfUseVersion, analyticsOptIn }
}
