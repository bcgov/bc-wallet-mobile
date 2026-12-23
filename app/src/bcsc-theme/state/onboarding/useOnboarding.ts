import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectOnboarding } from './selectors'

/**
 * The onboarding answers (intro seen, Terms of Use version accepted, analytics opt-in), and the only way to save
 * them. Every write changes what this hook returns at once. Bifold's own `store.onboarding` is separate: it tracks
 * Bifold's steps, such as its terms and the PIN.
 *
 * `updateAnalyticsOptIn` saves only the answer: starting and stopping the tracker stays with the caller.
 *
 * @returns The saved answers; `updateHasSeenOnboardingIntro`, `updateAcceptedTermsOfUseVersion` and
 *   `updateAnalyticsOptIn` to save each one.
 */
export const useOnboarding = () => {
  const [store, dispatch] = useStore<BCState>()
  const { hasSeenOnboardingIntro, acceptedTermsOfUseVersion, analyticsOptIn } = selectOnboarding(store)

  const updateHasSeenOnboardingIntro = useCallback(
    (hasSeen: boolean) => {
      dispatch({ type: BCDispatchAction.SEEN_ONBOARDING_INTRO, payload: [hasSeen] })
    },
    [dispatch]
  )

  const updateAcceptedTermsOfUseVersion = useCallback(
    (version: string) => {
      dispatch({ type: BCDispatchAction.UPDATE_ACCEPTED_TERMS_OF_USE_VERSION, payload: [version] })
    },
    [dispatch]
  )

  const updateAnalyticsOptIn = useCallback(
    (optIn: boolean) => {
      dispatch({ type: BCDispatchAction.UPDATE_ANALYTICS_OPT_IN, payload: [optIn] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({
      hasSeenOnboardingIntro,
      acceptedTermsOfUseVersion,
      analyticsOptIn,
      updateHasSeenOnboardingIntro,
      updateAcceptedTermsOfUseVersion,
      updateAnalyticsOptIn,
    }),
    [
      hasSeenOnboardingIntro,
      acceptedTermsOfUseVersion,
      analyticsOptIn,
      updateHasSeenOnboardingIntro,
      updateAcceptedTermsOfUseVersion,
      updateAnalyticsOptIn,
    ]
  )
}
