import { usePushNotifications } from '@/bcsc-theme/state/push-notifications/usePushNotifications'
import { BCState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const renderWithPreferences = (preferences: Partial<BCState['preferences']> = {}) =>
  renderHook(() => usePushNotifications(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ preferences: { ...initialState.preferences, ...preferences } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('usePushNotifications', () => {
  it('is off on a fresh install', () => {
    const { result } = renderWithPreferences()

    expect(result.current.pushNotificationsEnabled).toBe(false)
  })

  it('reads a stored choice to use them', () => {
    const { result } = renderWithPreferences({ usePushNotifications: true })

    expect(result.current.pushNotificationsEnabled).toBe(true)
  })

  it('turns push notifications on and off', async () => {
    const { result } = renderWithPreferences({ usePushNotifications: false })

    await act(async () => result.current.updatePushNotifications(true))
    expect(result.current.pushNotificationsEnabled).toBe(true)

    await act(async () => result.current.updatePushNotifications(false))
    expect(result.current.pushNotificationsEnabled).toBe(false)
  })
})
