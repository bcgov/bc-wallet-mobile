import { usePushNotifications } from '@/bcsc-theme/state/push-notifications/usePushNotifications'
import { BCState, initialState } from '@/store'
import { NotificationPermissionStatus } from '@/utils/PushNotificationsHelper'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { Platform } from 'react-native'
import { checkNotifications, requestNotifications, RESULTS } from 'react-native-permissions'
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

  describe('notification prompt', () => {
    const originalOS = Platform.OS
    const mockCheck = jest.mocked(checkNotifications)
    const mockRequest = jest.mocked(requestNotifications)
    const answer = (status: typeof RESULTS.GRANTED | typeof RESULTS.DENIED) => ({ status, settings: {} })

    beforeEach(async () => {
      Platform.OS = 'android'
      mockCheck.mockResolvedValueOnce(answer(RESULTS.DENIED))
      await AsyncStorage.clear()
    })

    afterEach(() => {
      Platform.OS = originalOS
      mockCheck.mockReset()
      mockRequest.mockReset()
    })

    it('reads as not prompted before any request', async () => {
      const { result } = renderWithPreferences()

      await expect(result.current.readNotificationPrompted()).resolves.toBe(false)
    })

    // The literal key that released builds wrote, so changing it fails here
    it('reads a prompt that an earlier build recorded', async () => {
      await AsyncStorage.setItem('userDeniedPushNotifications', 'true')
      const { result } = renderWithPreferences()

      await expect(result.current.readNotificationPrompted()).resolves.toBe(true)
    })

    it.each([
      [RESULTS.GRANTED, NotificationPermissionStatus.GRANTED],
      [RESULTS.DENIED, NotificationPermissionStatus.DENIED],
    ])('resolves with the OS answer %s and reads as prompted afterwards', async (osStatus, expected) => {
      mockRequest.mockResolvedValueOnce(answer(osStatus))
      const { result } = renderWithPreferences()

      await expect(result.current.requestNotificationPermission()).resolves.toBe(expected)

      await expect(result.current.readNotificationPrompted()).resolves.toBe(true)
    })

    it('rejects a failed request and stays not prompted', async () => {
      mockRequest.mockRejectedValueOnce(new Error('request failed'))
      const { result } = renderWithPreferences()

      await expect(result.current.requestNotificationPermission()).rejects.toThrow('request failed')

      await expect(result.current.readNotificationPrompted()).resolves.toBe(false)
    })
  })
})
