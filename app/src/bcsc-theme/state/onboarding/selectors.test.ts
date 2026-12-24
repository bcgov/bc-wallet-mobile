import { selectOnboarding } from '@/bcsc-theme/state/onboarding/selectors'
import { BCSCState, BCState, initialState } from '@/store'

const stateWith = (bcsc: Partial<BCSCState>): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, ...bcsc },
})

describe('selectOnboarding', () => {
  it('reads the saved answers', () => {
    const answers = selectOnboarding(
      stateWith({ hasSeenOnboardingIntro: true, acceptedTermsOfUseVersion: '8', analyticsOptIn: true })
    )

    expect(answers).toEqual({ hasSeenOnboardingIntro: true, acceptedTermsOfUseVersion: '8', analyticsOptIn: true })
  })

  it('reads an intro never recorded as not seen, and terms never recorded as undefined', () => {
    const answers = selectOnboarding(
      stateWith({ hasSeenOnboardingIntro: undefined, acceptedTermsOfUseVersion: undefined, analyticsOptIn: true })
    )

    expect(answers).toEqual({
      hasSeenOnboardingIntro: false,
      acceptedTermsOfUseVersion: undefined,
      analyticsOptIn: true,
    })
  })
})
