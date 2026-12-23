import { usePushNotifications } from '@/bcsc-theme/state/push-notifications/usePushNotifications'
import { initialState } from '@/store'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import React from 'react'
import { Linking, Text } from 'react-native'
import { NotificationSettingsScreen } from './NotificationSettingsScreen'

const NPStatus = { DENIED: 'denied', GRANTED: 'granted', UNKNOWN: 'unknown', BLOCKED: 'blocked' }

const mockStatus = jest.fn()
const mockSetup = jest.fn()
const mockActivate = jest.fn()
const mockHasPrompted = jest.fn()

jest.mock('@/utils/PushNotificationsHelper', () => ({
  NotificationPermissionStatus: { DENIED: 'denied', GRANTED: 'granted', UNKNOWN: 'unknown', BLOCKED: 'blocked' },
  status: (...args: unknown[]) => mockStatus(...args),
  setup: (...args: unknown[]) => mockSetup(...args),
  activate: (...args: unknown[]) => mockActivate(...args),
  hasPromptedForNotifications: (...args: unknown[]) => mockHasPrompted(...args),
}))

jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgentSafe: () => ({ agent: { id: 'agent' } }),
}))

const tid = (key: string) => testIdWithKey(key)

const PreferenceProbe = () => {
  const { pushNotificationsEnabled } = usePushNotifications()
  return <Text testID="preference-probe">{String(pushNotificationsEnabled)}</Text>
}

const preference = () => screen.getByTestId('preference-probe').props.children

const renderScreen = (pushNotificationsEnabled = false) =>
  render(
    <BasicAppContext
      initialStateOverride={{
        preferences: { ...initialState.preferences, usePushNotifications: pushNotificationsEnabled },
      }}
    >
      <NotificationSettingsScreen />
      <PreferenceProbe />
    </BasicAppContext>
  )

describe('NotificationSettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockStatus.mockResolvedValue(NPStatus.UNKNOWN)
    mockSetup.mockResolvedValue(NPStatus.GRANTED)
    mockActivate.mockResolvedValue(undefined)
    mockHasPrompted.mockResolvedValue(false)
  })

  it('reports "on" and opens device settings once prompted and permission is granted', async () => {
    mockStatus.mockResolvedValue(NPStatus.GRANTED)
    mockHasPrompted.mockResolvedValue(true)
    const spy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined as never)

    renderScreen()

    expect(await screen.findByText('BCSC.Settings.NotificationsStatusOn')).toBeTruthy()

    fireEvent.press(await screen.findByTestId(tid('OpenNotificationSettings')))
    expect(spy).toHaveBeenCalled()
    // The in-app enable flow is not offered once the user has been prompted.
    expect(screen.queryByTestId(tid('EnableNotifications'))).toBeNull()
    spy.mockRestore()
  })

  it('reports "off" with the device-settings redirect once prompted and permission is denied', async () => {
    mockStatus.mockResolvedValue(NPStatus.DENIED)
    mockHasPrompted.mockResolvedValue(true)

    renderScreen()

    expect(await screen.findByText('BCSC.Settings.NotificationsStatusOff')).toBeTruthy()
    expect(screen.getByTestId(tid('OpenNotificationSettings'))).toBeTruthy()
    expect(screen.queryByTestId(tid('EnableNotifications'))).toBeNull()
  })

  it('offers the in-app enable flow and registers with the mediator when never prompted', async () => {
    mockStatus.mockResolvedValue(NPStatus.UNKNOWN)
    mockHasPrompted.mockResolvedValue(false)

    renderScreen()

    fireEvent.press(await screen.findByTestId(tid('EnableNotifications')))

    await waitFor(() => expect(mockSetup).toHaveBeenCalled())
    await waitFor(() => expect(mockActivate).toHaveBeenCalled())
  })

  it('keeps the enable flow available when the permission request fails', async () => {
    mockSetup.mockRejectedValue(new Error('request failed'))

    renderScreen()

    fireEvent.press(await screen.findByTestId(tid('EnableNotifications')))

    await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId(tid('EnableNotifications'))).toBeTruthy()
    expect(screen.queryByTestId(tid('OpenNotificationSettings'))).toBeNull()
    expect(mockActivate).not.toHaveBeenCalled()
  })

  describe('the push notification setting', () => {
    it('turns on to match a permission granted in device settings', async () => {
      mockStatus.mockResolvedValue(NPStatus.GRANTED)

      renderScreen(false)

      await waitFor(() => expect(preference()).toBe('true'))
    })

    it.each([NPStatus.DENIED, NPStatus.BLOCKED])(
      'turns off to match a permission %s in device settings',
      async (status) => {
        mockStatus.mockResolvedValue(status)

        renderScreen(true)

        await waitFor(() => expect(preference()).toBe('false'))
      }
    )

    it('turns on when the user allows notifications from the enable flow', async () => {
      renderScreen(false)

      fireEvent.press(await screen.findByTestId(tid('EnableNotifications')))

      await waitFor(() => expect(mockActivate).toHaveBeenCalled())
      expect(preference()).toBe('true')
    })

    it('turns off when the permission request fails', async () => {
      mockSetup.mockRejectedValue(new Error('request failed'))

      renderScreen(true)

      fireEvent.press(await screen.findByTestId(tid('EnableNotifications')))

      await waitFor(() => expect(mockStatus).toHaveBeenCalledTimes(2))
      expect(preference()).toBe('false')
    })
  })
})
