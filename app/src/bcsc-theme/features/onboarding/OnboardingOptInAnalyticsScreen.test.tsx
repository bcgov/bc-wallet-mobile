import { useOnboarding } from '@/bcsc-theme/state/onboarding/useOnboarding'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { BCSCState, initialState } from '@/store'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { PersistentStorage } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native'
import React, { PropsWithChildren } from 'react'
import * as PushNotifications from '../../../utils/PushNotificationsHelper'
import { OnboardingOptInAnalyticsScreen } from './OnboardingOptInAnalyticsScreen'

jest.mock('../../../utils/PushNotificationsHelper', () => ({
  status: jest.fn(),
  NotificationPermissionStatus: {
    DENIED: 'denied',
    GRANTED: 'granted',
    UNKNOWN: 'unknown',
    BLOCKED: 'blocked',
  },
}))

// The real singleton constructs a Snowplow tracker over native modules on opt-in.
jest.mock('@/utils/analytics/analytics-singleton', () => ({
  Analytics: { initializeTracker: jest.fn() },
}))

describe('OnboardingOptInAnalytics', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
    jest.spyOn(PersistentStorage, 'storeValueForKey').mockResolvedValue()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  const renderScreen = () =>
    render(
      <BasicAppContext>
        <OnboardingOptInAnalyticsScreen navigation={mockNavigation as never} />
      </BasicAppContext>
    )

  // The screen beside the hook, so a test reads the saved answer without knowing where it is stored
  const renderWithAnswers = (bcsc: Partial<BCSCState> = {}) =>
    renderHook(() => useOnboarding(), {
      wrapper: ({ children }: PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...bcsc } }}>
          <OnboardingOptInAnalyticsScreen navigation={mockNavigation as never} />
          {children}
        </BasicAppContext>
      ),
    })

  it('renders correctly', () => {
    expect(renderScreen()).toMatchSnapshot()
  })

  it('continues to the notifications screen when notification permission is not granted', async () => {
    jest
      .mocked(PushNotifications.status)
      .mockResolvedValue(PushNotifications.NotificationPermissionStatus.DENIED as never)

    const tree = renderScreen()
    fireEvent.press(tree.getByTestId('com.ariesbifold:id/Decline'))

    await waitFor(() => {
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.OnboardingNotifications)
    })
  })

  it('skips straight to the secure-app screen when notification permission is already granted', async () => {
    jest
      .mocked(PushNotifications.status)
      .mockResolvedValue(PushNotifications.NotificationPermissionStatus.GRANTED as never)

    const tree = renderScreen()
    fireEvent.press(tree.getByTestId('com.ariesbifold:id/Decline'))

    await waitFor(() => {
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.OnboardingSecureApp)
    })
  })

  it('saves the opt-in once the tracker has started', async () => {
    jest.mocked(Analytics.initializeTracker).mockResolvedValue(undefined)
    const { result } = renderWithAnswers()

    fireEvent.press(screen.getByTestId('com.ariesbifold:id/Accept'))

    await waitFor(() => expect(result.current.analyticsOptIn).toBe(true))
  })

  it('leaves analytics off when the tracker fails to start', async () => {
    jest.mocked(Analytics.initializeTracker).mockRejectedValue(new Error('no tracker'))
    const { result } = renderWithAnswers()

    fireEvent.press(screen.getByTestId('com.ariesbifold:id/Accept'))

    await waitFor(() => expect(mockNavigation.navigate).toHaveBeenCalled())
    expect(result.current.analyticsOptIn).toBe(false)
  })

  it('saves a decline', async () => {
    const { result } = renderWithAnswers({ analyticsOptIn: true })

    fireEvent.press(screen.getByTestId('com.ariesbifold:id/Decline'))

    await waitFor(() => expect(result.current.analyticsOptIn).toBe(false))
  })
})
