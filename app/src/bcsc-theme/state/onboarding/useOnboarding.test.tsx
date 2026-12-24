import { useOnboarding } from '@/bcsc-theme/state/onboarding/useOnboarding'
import { BCDispatchAction, BCSCState, BCState, initialState } from '@/store'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'

const answered: Partial<BCSCState> = {
  hasSeenOnboardingIntro: true,
  acceptedTermsOfUseVersion: '8',
  analyticsOptIn: true,
}

const renderWithAnswers = (bcsc: Partial<BCSCState> = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { onboarding: useOnboarding(), dispatch }
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...bcsc } }}>{children}</BasicAppContext>
      ),
    }
  )

describe('useOnboarding', () => {
  it('returns the saved answers', () => {
    const { result } = renderWithAnswers(answered)

    expect(result.current.onboarding).toMatchObject(answered)
  })

  it('reports no intro seen, no accepted terms and no opt-in on a new install', () => {
    const { result } = renderWithAnswers()

    expect(result.current.onboarding.hasSeenOnboardingIntro).toBe(false)
    // Undefined, not empty: the terms check records the current version for these users instead of asking them again
    expect(result.current.onboarding.acceptedTermsOfUseVersion).toBeUndefined()
    expect(result.current.onboarding.analyticsOptIn).toBe(false)
  })

  it('returns the intro as seen once it is saved, and not once it is cleared', () => {
    const { result } = renderWithAnswers()

    act(() => result.current.onboarding.updateHasSeenOnboardingIntro(true))
    expect(result.current.onboarding.hasSeenOnboardingIntro).toBe(true)

    act(() => result.current.onboarding.updateHasSeenOnboardingIntro(false))
    expect(result.current.onboarding.hasSeenOnboardingIntro).toBe(false)
  })

  it('returns the terms version the user accepted last', () => {
    const { result } = renderWithAnswers({ acceptedTermsOfUseVersion: '8' })

    act(() => result.current.onboarding.updateAcceptedTermsOfUseVersion('9'))

    expect(result.current.onboarding.acceptedTermsOfUseVersion).toBe('9')
  })

  it('returns the analytics opt-in once it is saved, and not once it is withdrawn', () => {
    const { result } = renderWithAnswers()

    act(() => result.current.onboarding.updateAnalyticsOptIn(true))
    expect(result.current.onboarding.analyticsOptIn).toBe(true)

    act(() => result.current.onboarding.updateAnalyticsOptIn(false))
    expect(result.current.onboarding.analyticsOptIn).toBe(false)
  })

  it('forgets every answer on an app reset, so onboarding asks again', () => {
    const { result } = renderWithAnswers(answered)

    act(() => result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC }))

    expect(result.current.onboarding.hasSeenOnboardingIntro).toBe(false)
    expect(result.current.onboarding.acceptedTermsOfUseVersion).toBeUndefined()
    expect(result.current.onboarding.analyticsOptIn).toBe(false)
  })

  it('keeps the same object after an unrelated store write', () => {
    const { result } = renderWithAnswers(answered)
    const before = result.current.onboarding

    act(() => result.current.dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [true] }))

    expect(result.current.onboarding).toBe(before)
  })
})
