import { BCSCLoadingProvider } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { useFocusEffect } from '@react-navigation/native'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native'
import React, { useEffect } from 'react'
import { Linking } from 'react-native'
import { AccountSecurityMethod, getAccountSecurityMethod } from 'react-native-bcsc-core'
import { SettingsContent } from './SettingsContent'

const tid = (key: string) => testIdWithKey(key)

const mockStatus = jest.fn()

jest.mock('@/utils/PushNotificationsHelper', () => ({
  NotificationPermissionStatus: { DENIED: 'denied', GRANTED: 'granted', UNKNOWN: 'unknown', BLOCKED: 'blocked' },
  status: (...args: unknown[]) => mockStatus(...args),
}))

// The real singleton constructs a Snowplow tracker over native modules on opt-in/out.
jest.mock('@/utils/analytics/analytics-singleton', () => ({
  Analytics: {
    initializeTracker: jest.fn().mockResolvedValue(undefined),
    stopTracking: jest.fn(),
  },
}))

const baseProps = {
  onContactUs: jest.fn(),
  onHelp: jest.fn(),
  onPrivacy: jest.fn(),
  onPressDeveloperMode: jest.fn(),
  onEditNickname: jest.fn(),
  onForgetAllPairings: jest.fn(),
  onAutoLock: jest.fn(),
  onAppSecurity: jest.fn(),
  onChangePIN: jest.fn(),
  onResetWallet: jest.fn(),
  onRemoveAccount: jest.fn(),
}

const renderWithState = (override: Record<string, unknown> = {}) =>
  render(
    <BasicAppContext initialStateOverride={override as never}>
      <BCSCLoadingProvider>
        <SettingsContent {...baseProps} />
      </BCSCLoadingProvider>
    </BasicAppContext>
  )

// The OS notification-permission read resolves after mount; wait for it so its state update lands inside act.
const waitForNotificationStatus = () =>
  waitFor(() => expect(within(screen.getByTestId(tid('Notifications'))).getByText('ON')).toBeTruthy())

describe('SettingsContent', () => {
  beforeEach(() => {
    mockStatus.mockResolvedValue('granted')
  })

  it('renders only public rows when unauthenticated', () => {
    renderWithState()
    expect(screen.queryByTestId(tid('AppSecurity'))).toBeNull()
    expect(screen.queryByTestId(tid('AnalyticsOptIn'))).toBeNull()
    expect(screen.getByTestId(tid('Help'))).toBeTruthy()
    expect(screen.getByTestId(tid('Privacy'))).toBeTruthy()
  })

  it('renders authenticated rows when authenticated', async () => {
    renderWithState({ authentication: { didAuthenticate: true }, bcscSecure: { hasCredentialRecord: true } })
    expect(await screen.findByTestId(tid('AppSecurity'))).toBeTruthy()
    expect(screen.getByTestId(tid('AutoLock'))).toBeTruthy()
    expect(screen.getByTestId(tid('ForgetPairings'))).toBeTruthy()
    expect(screen.getByTestId(tid('AnalyticsOptIn'))).toBeTruthy()
    expect(screen.getByTestId(tid('ResetWallet'))).toBeTruthy()
    expect(screen.getByTestId(tid('RemoveAccount'))).toBeTruthy()
  })

  // The test i18n returns keys, so these check which string the row picks rather than its wording
  describe('auto lock row', () => {
    const authenticated = { authentication: { didAuthenticate: true }, bcscSecure: { hasCredentialRecord: true } }

    it('shows the chosen minutes and spells the unit out for screen readers', async () => {
      renderWithState({ ...authenticated, preferences: { autoLockTime: 3 } })
      const row = await screen.findByTestId(tid('AutoLock'))
      expect(within(row).getByText('AutoLockTimes.Preview')).toBeTruthy()
      expect(row.props.accessibilityLabel).toBe('Settings.AutoLockTimeAccessibilityLabel')
    })

    it('shows Never rather than 0 min when auto lock is off', async () => {
      renderWithState({ ...authenticated, preferences: { autoLockTime: 0 } })
      const row = await screen.findByTestId(tid('AutoLock'))
      expect(within(row).getByText('AutoLockTimes.Never')).toBeTruthy()
      expect(within(row).queryByText('AutoLockTimes.Preview')).toBeNull()
      expect(row.props.accessibilityLabel).toBeUndefined()
    })
  })

  it('shows the device-management rows for a device that IAS verified by transfer, before setup is finished', async () => {
    renderWithState({ authentication: { didAuthenticate: true }, bcscSecure: { refreshToken: 'token' } })
    expect(await screen.findByTestId(tid('ForgetPairings'))).toBeTruthy()
  })

  describe('ChangePIN row', () => {
    const focusEffectMock = useFocusEffect as jest.Mock

    beforeEach(() => {
      // Run the focus callback as an effect, emulating the screen gaining focus after render
      focusEffectMock.mockImplementation((callback: () => void) => {
        useEffect(callback, [callback])
      })
    })

    afterEach(() => {
      focusEffectMock.mockReset()
    })

    it('shows ChangePIN on the first render for a PIN account, without a native read', async () => {
      renderWithState({
        authentication: { didAuthenticate: true },
        bcscSecure: { securityMethod: AccountSecurityMethod.PinWithDeviceAuth },
      })
      expect(screen.getByTestId(tid('ChangePIN'))).toBeTruthy()
      expect(getAccountSecurityMethod).not.toHaveBeenCalled()
      await waitForNotificationStatus()
    })

    it('never shows ChangePIN for a device-auth account', async () => {
      renderWithState({
        authentication: { didAuthenticate: true },
        bcscSecure: { securityMethod: AccountSecurityMethod.DeviceAuth },
      })
      expect(screen.queryByTestId(tid('ChangePIN'))).toBeNull()
      expect(getAccountSecurityMethod).not.toHaveBeenCalled()
      await waitForNotificationStatus()
    })

    it('hides ChangePIN until the method is read from the account record when secure state has none', async () => {
      jest.mocked(getAccountSecurityMethod).mockResolvedValue(AccountSecurityMethod.PinNoDeviceAuth)
      renderWithState({ authentication: { didAuthenticate: true } })
      expect(screen.queryByTestId(tid('ChangePIN'))).toBeNull()

      expect(await screen.findByTestId(tid('ChangePIN'))).toBeTruthy()
      expect(getAccountSecurityMethod).toHaveBeenCalledTimes(1)
    })

    it('does not read the account record before authentication', () => {
      renderWithState()
      expect(getAccountSecurityMethod).not.toHaveBeenCalled()
    })
  })

  it('shows the Notifications row ON when OS notification permission is granted', async () => {
    mockStatus.mockResolvedValue('granted')
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('Notifications'))
    expect(await within(row).findByText('ON')).toBeTruthy()
  })

  it('shows the Notifications row OFF when OS notification permission is denied', async () => {
    mockStatus.mockResolvedValue('denied')
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('Notifications'))
    expect(await within(row).findByText('OFF')).toBeTruthy()
  })

  it('shows OFF Notifications state while the permission status is unknown', async () => {
    mockStatus.mockResolvedValue('unknown')
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('Notifications'))
    expect(within(row).queryByText('ON')).toBeNull()
    expect(await within(row).findByText('OFF')).toBeTruthy()
  })

  it('flips the Analytics Opt-In row from OFF to ON when pressed', async () => {
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('AnalyticsOptIn'))
    expect(within(row).getByText('OFF')).toBeTruthy()

    fireEvent.press(row)

    expect(Analytics.initializeTracker).toHaveBeenCalled()
    await waitFor(() => {
      expect(within(row).getByText('ON')).toBeTruthy()
    })
  })

  it('keeps the Analytics Opt-In row OFF when the tracker fails to start', async () => {
    jest.mocked(Analytics.initializeTracker).mockRejectedValueOnce(new Error('no tracker'))
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('AnalyticsOptIn'))

    await act(async () => {
      fireEvent.press(row)
    })

    expect(Analytics.initializeTracker).toHaveBeenCalled()
    expect(within(row).getByText('OFF')).toBeTruthy()
  })

  it('flips the Analytics Opt-In row from ON to OFF when pressed', async () => {
    renderWithState({ authentication: { didAuthenticate: true }, bcsc: { analyticsOptIn: true } })
    const row = await screen.findByTestId(tid('AnalyticsOptIn'))
    expect(within(row).getByText('ON')).toBeTruthy()

    fireEvent.press(row)

    expect(Analytics.stopTracking).toHaveBeenCalled()
    await waitFor(() => {
      expect(within(row).getByText('OFF')).toBeTruthy()
    })
  })

  it('invokes onHelp and onPrivacy from public rows', () => {
    renderWithState()
    fireEvent.press(screen.getByTestId(tid('Help')))
    fireEvent.press(screen.getByTestId(tid('Privacy')))
    expect(baseProps.onHelp).toHaveBeenCalled()
    expect(baseProps.onPrivacy).toHaveBeenCalled()
  })

  it('shows DeveloperMode row when developer mode is enabled and authenticated', async () => {
    renderWithState({
      authentication: { didAuthenticate: true },
      preferences: { developerModeEnabled: true } as never,
    })
    expect(await screen.findByTestId(tid('DeveloperMode'))).toBeTruthy()
  })

  it('opens external URL rows (Feedback, Accessibility, TermsOfUse)', async () => {
    const spy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never)
    renderWithState()
    fireEvent.press(screen.getByTestId(tid('Feedback')))
    fireEvent.press(screen.getByTestId(tid('Accessibility')))
    fireEvent.press(screen.getByTestId(tid('TermsOfUse')))
    expect(spy).toHaveBeenCalledTimes(3)
    expect(spy).toHaveBeenCalledWith(
      'https://www2.gov.bc.ca/gov/content/governments/government-id/bcservicescardapp#accessibility'
    )
    spy.mockRestore()
  })

  it('invokes onContactUs when ContactUs is pressed', () => {
    renderWithState()
    fireEvent.press(screen.getByTestId(tid('ContactUs')))
    expect(baseProps.onContactUs).toHaveBeenCalled()
  })

  it('turns developer mode on and opens it after eleven taps on the version', async () => {
    renderWithState({ authentication: { didAuthenticate: true } })
    const version = screen.getByText(/^Version /)

    for (let i = 0; i < 10; i++) {
      fireEvent.press(version)
    }
    expect(baseProps.onPressDeveloperMode).not.toHaveBeenCalled()
    expect(screen.queryByTestId(tid('DeveloperMode'))).toBeNull()

    fireEvent.press(version)

    expect(baseProps.onPressDeveloperMode).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId(tid('DeveloperMode'))).toBeTruthy()
  })

  it('invokes onPressDeveloperMode when DeveloperMode row is pressed', async () => {
    renderWithState({
      authentication: { didAuthenticate: true },
      preferences: { developerModeEnabled: true } as never,
    })
    fireEvent.press(await screen.findByTestId(tid('DeveloperMode')))
    expect(baseProps.onPressDeveloperMode).toHaveBeenCalled()
  })

  it('renders the ResetWallet row and invokes onResetWallet when pressed', async () => {
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('ResetWallet'))
    fireEvent.press(row)
    expect(baseProps.onResetWallet).toHaveBeenCalled()
  })

  it('hides ResetWallet row when onResetWallet is not provided', async () => {
    render(
      <BasicAppContext initialStateOverride={{ authentication: { didAuthenticate: true } } as never}>
        <BCSCLoadingProvider>
          <SettingsContent {...baseProps} onResetWallet={undefined} />
        </BCSCLoadingProvider>
      </BasicAppContext>
    )
    expect(screen.queryByTestId(tid('ResetWallet'))).toBeNull()
    await waitForNotificationStatus()
  })

  it('renders the RemoveAccount row and invokes onRemoveAccount when pressed', async () => {
    renderWithState({ authentication: { didAuthenticate: true } })
    const row = await screen.findByTestId(tid('RemoveAccount'))
    fireEvent.press(row)
    expect(baseProps.onRemoveAccount).toHaveBeenCalled()
  })

  it('hides the section content when its chevron is pressed, and shows it again on a second press', async () => {
    renderWithState()

    // Unauthenticated view renders exactly two collapsible sections: Help, then More Info.
    // Index 0 is the Help section's chevron.
    const [helpChevron] = screen.getAllByTestId(tid('SectionHeaderChevron'))

    expect(screen.getByTestId(tid('Help'))).toBeTruthy()
    expect(screen.getByTestId(tid('ContactUs'))).toBeTruthy()
    expect(screen.getByTestId(tid('Feedback'))).toBeTruthy()

    // NOTE: The chevron uses `preventDoublePress` under the hood,
    // this await triggers the next tick to ensure the second press
    // is not ignored by the double-press prevention logic.
    await fireEvent.press(helpChevron)

    expect(screen.queryByTestId(tid('Help'))).toBeNull()
    expect(screen.queryByTestId(tid('ContactUs'))).toBeNull()
    expect(screen.queryByTestId(tid('Feedback'))).toBeNull()
    // The other section's content is untouched.
    expect(screen.getByTestId(tid('Accessibility'))).toBeTruthy()
    expect(screen.getByTestId(tid('TermsOfUse'))).toBeTruthy()

    fireEvent.press(helpChevron)

    expect(screen.getByTestId(tid('Help'))).toBeTruthy()
    expect(screen.getByTestId(tid('ContactUs'))).toBeTruthy()
    expect(screen.getByTestId(tid('Feedback'))).toBeTruthy()
  })

  it('gives the section chevrons no vertical hitSlop, so they cannot take taps from the control above', () => {
    renderWithState()

    for (const chevron of screen.getAllByTestId(tid('SectionHeaderChevron'))) {
      expect(chevron.props.hitSlop).toMatchObject({ top: 0, bottom: 0 })
    }
  })

  it('gives the edit pencil no left or bottom hitSlop, so it cannot take taps from the account name or the chevron below', async () => {
    renderWithState({ authentication: { didAuthenticate: true }, bcscSecure: { hasCredentialRecord: true } })

    expect(screen.getByTestId(tid('EditProfile')).props.hitSlop).toMatchObject({ left: 0, bottom: 0 })
    await waitForNotificationStatus()
  })
})
