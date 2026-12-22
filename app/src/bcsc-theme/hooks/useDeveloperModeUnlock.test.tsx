import { useDeveloperModeUnlock } from '@/bcsc-theme/hooks/useDeveloperModeUnlock'
import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../__mocks__/helpers/app'

// Renders the unlock hook next to usePreferences, so the tests read developer mode the way callers do
const renderUnlock = (onUnlocked?: () => void) =>
  renderHook(() => ({ unlock: useDeveloperModeUnlock(onUnlocked), preferences: usePreferences() }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext
        initialStateOverride={{ preferences: { ...initialState.preferences, developerModeEnabled: false } }}
      >
        {children}
      </BasicAppContext>
    ),
  })

const tap = async (result: ReturnType<typeof renderUnlock>['result'], times: number) => {
  for (let i = 0; i < times; i++) {
    await act(async () => result.current.unlock.incrementDeveloperMenuCounter())
  }
}

describe('useDeveloperModeUnlock', () => {
  it('leaves developer mode off after ten taps', async () => {
    const onUnlocked = jest.fn()
    const { result } = renderUnlock(onUnlocked)

    await tap(result, 10)

    expect(result.current.preferences.developerModeEnabled).toBe(false)
    expect(onUnlocked).not.toHaveBeenCalled()
  })

  it('turns developer mode on at the eleventh tap, as the e2e helper expects, and tells the caller', async () => {
    const onUnlocked = jest.fn()
    const { result } = renderUnlock(onUnlocked)

    await tap(result, 11)

    expect(result.current.preferences.developerModeEnabled).toBe(true)
    expect(onUnlocked).toHaveBeenCalledTimes(1)
  })

  it('needs the full count again after unlocking', async () => {
    const onUnlocked = jest.fn()
    const { result } = renderUnlock(onUnlocked)

    await tap(result, 11)
    await tap(result, 10)

    expect(onUnlocked).toHaveBeenCalledTimes(1)
  })

  it('works without a callback', async () => {
    const { result } = renderUnlock()

    await tap(result, 11)

    expect(result.current.preferences.developerModeEnabled).toBe(true)
  })
})
