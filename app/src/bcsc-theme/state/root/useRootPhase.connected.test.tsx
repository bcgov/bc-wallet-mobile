import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import React from 'react'
import { RootPhase } from './root-phase'
import { useRootPhase } from './useRootPhase'

describe('useRootPhase with the real store', () => {
  it('re-derives when the store or the routing facts change', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => <BasicAppContext>{children}</BasicAppContext>
    const noFacts = { showVerifyStack: false, registrationLost: false, updateRequired: false }
    const { result, rerender } = renderHook(
      (facts: typeof noFacts) => {
        const [, dispatch] = useStore<BCState>()
        const phase = useRootPhase({ appReady: true, awaitingStatus: false, ...facts })

        return { dispatch, phase }
      },
      { wrapper, initialProps: noFacts }
    )
    expect(result.current.phase).toBe(RootPhase.Onboarding)

    // Creating the PIN completes onboarding: the account exists and the app is unlocked
    act(() => {
      result.current.dispatch({ type: BCDispatchAction.SUCCESSFUL_AUTH })
    })

    expect(result.current.phase).toBe(RootPhase.Main)

    rerender({ ...noFacts, showVerifyStack: true })

    expect(result.current.phase).toBe(RootPhase.Verify)

    rerender({ ...noFacts, showVerifyStack: true, registrationLost: true })

    expect(result.current.phase).toBe(RootPhase.Recovery)

    rerender({ showVerifyStack: true, registrationLost: true, updateRequired: true })

    expect(result.current.phase).toBe(RootPhase.Update)
  })
})
