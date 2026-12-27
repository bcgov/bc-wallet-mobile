import { STACK_LOADING_REVEAL_DELAY_MS, SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { act, render } from '@testing-library/react-native'
import React from 'react'
import { useBCSCAccount } from '../contexts/BCSCAccountContext'
import { useServerStatus } from '../contexts/ServerStatusContext'
import * as PairingModule from '../features/pairing'
import { PairingNavigationListener, PairingPayload } from '../features/pairing/types'
import ConnectionLoadingScreen from '../features/qr-core/ConnectionLoadingScreen'
import { useSystemChecks } from '../hooks/useSystemChecks'
import { useVerificationState } from '../state/verification/useVerificationState'
import { BCSCScreens } from '../types/navigators'
import MainStack from './MainStack'

jest.mock('@/bcsc-theme/contexts/BCSCAccountContext')

let capturedNavigationListener: PairingNavigationListener | undefined

const mockUnsubscribe = jest.fn()
const mockOnNavigationRequest = jest.fn((listener: PairingNavigationListener) => {
  capturedNavigationListener = listener
  return mockUnsubscribe
})
const mockConsumePendingPairing = jest.fn((): PairingPayload | null => null)
const mockProcessPendingPairing = jest.fn()
const mockLogger = { error: jest.fn() }

const makePairingService = () => ({
  consumePendingPairing: mockConsumePendingPairing,
  onNavigationRequest: mockOnNavigationRequest,
  processPendingPairing: mockProcessPendingPairing,
})

jest.mock('@bifold/core')
jest.mock('@react-navigation/native')
jest.mock('@react-navigation/stack', () => {
  const Screen = ({ children }: any) => children
  Screen.displayName = 'Screen'
  const Navigator = ({ children }: any) => children
  Navigator.displayName = 'Navigator'
  return {
    createStackNavigator: () => ({
      Navigator,
      Screen,
    }),
    // Exposed directly (not just via createStackNavigator()) so tests can grab the same
    // instances with jest.requireMock, to assert the navigator is actually mounted.
    Navigator,
    Screen,
  }
})
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
jest.mock('@/constants', () => ({
  DEFAULT_HEADER_TITLE_CONTAINER_STYLE: {},
  HelpCentreUrl: { COMPUTER_LOGIN: 'https://example.com' },
  Mode: { BCWallet: 'bcwallet', BCSC: 'bcsc' },
  STACK_LOADING_REVEAL_DELAY_MS: 250,
  SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS: 10000,
}))
jest.mock('../contexts/BCSCStackContext', () => ({
  useBCSCStack: jest.fn(),
}))
// Whether the global loading overlay is up when the stack renders
const mockOverlayUp = jest.fn()
jest.mock('../contexts/BCSCLoadingContext', () => ({
  LoadingScreen: 'LoadingScreen',
  useLoadingScreen: () => ({ isLoading: mockOverlayUp() }),
}))
jest.mock('../components/WaitingScreenContent', () => ({ WaitingScreenContent: 'WaitingScreenContent' }))
jest.mock('../hooks/useSystemChecks', () => ({
  SystemCheckScope: { MAIN_STACK: 'MAIN_STACK' },
  useSystemChecks: jest.fn(() => ({ hasSettled: true, decidesHomeCard: true })),
}))
jest.mock('../contexts/ServerStatusContext', () => ({
  useServerStatus: jest.fn(() => ({ hasChecked: true })),
}))
jest.mock('../state/verification/useVerificationState', () => ({
  useVerificationState: jest.fn(() => ({ isVerified: true })),
}))
jest.mock('../features/pairing', () => ({
  usePairingService: jest.fn(),
  pairingPayloadToServiceLoginParams: jest.fn(),
}))
jest.mock('../features/connection-invitation', () => ({
  useConnectionInvitationDeepLink: jest.fn(),
}))
jest.mock('../features/verification-response/useVerificationResponseListener', () => ({
  useVerificationResponseListener: jest.fn(),
}))
jest.mock('../features/agent', () => ({
  AgentReadyGate: ({ children }: any) => children,
  BifoldScope: ({ children }: any) => children,
  // Tags what it wraps, so a test can tell a gated route from a bare one
  withAgentReadyGate: (Component: any) => ({ gated: Component }),
}))
jest.mock('../components/FloatingHelpMenuHeaderButton', () => ({
  createFloatingHelpMenuButton: jest.fn(() => () => null),
}))
jest.mock('../components/HeaderBackButton', () => ({
  createHeaderBackButton: jest.fn(() => null),
}))
jest.mock('../components/NavigationHeaders', () => ({
  createStackHeader: jest.fn(() => null),
}))
jest.mock('./stack-utils', () => ({
  getDefaultModalOptions: jest.fn(() => ({})),
}))
jest.mock('./header-options', () => ({
  getMainStackHeaderOptions: jest.fn(() => ({})),
}))
jest.mock('./TabStack', () => 'BCSCTabStack')
jest.mock('../../screens/Developer', () => 'Developer')
jest.mock('../features/account-transfer/transferer/TransferQRDisplayScreen', () => 'TransferQRDisplayScreen')
jest.mock('../features/account-transfer/transferer/TransferQRInformationScreen', () => 'TransferQRInformationScreen')
jest.mock('../features/account-transfer/transferer/TransferSuccessScreen', () => 'TransferSuccessScreen')
jest.mock('../features/account-transfer/transferee/TransferScanLockoutScreen', () => 'TransferScanLockoutScreen')
jest.mock('../features/account/AccountRenewalFinalWarningScreen', () => ({
  AccountRenewalFinalWarningScreen: 'AccountRenewalFinalWarningScreen',
}))
jest.mock('../features/account/AccountRenewalFirstWarningScreen', () => ({
  AccountRenewalFirstWarningScreen: 'AccountRenewalFirstWarningScreen',
}))
jest.mock('../features/account/AccountRenewalInformationScreen', () => ({
  AccountRenewalInformationScreen: 'AccountRenewalInformationScreen',
}))
jest.mock('../features/account/EditNicknameScreen', () => 'EditNicknameScreen')
jest.mock('../features/account/RemoveAccountConfirmationScreen', () => ({
  MainRemoveAccountConfirmationScreen: 'MainRemoveAccountConfirmationScreen',
}))
jest.mock('../features/account/TransferAgeRestrictionScreen', () => 'TransferAgeRestrictionScreen')
jest.mock('../features/auth/MainChangePINScreen', () => ({ MainChangePINScreen: 'MainChangePINScreen' }))
jest.mock('../features/auth/MainChangeSecurityScreen', () => ({
  MainChangeSecurityScreen: 'MainChangeSecurityScreen',
}))
jest.mock('../features/modal/DeviceInvalidated', () => ({ DeviceInvalidated: 'DeviceInvalidated' }))
jest.mock('../features/modal/InternetDisconnected', () => ({ InternetDisconnected: 'InternetDisconnected' }))
jest.mock('../features/modal/MandatoryUpdate', () => ({ MandatoryUpdate: 'MandatoryUpdate' }))
jest.mock('../features/modal/ServiceOutage', () => ({ ServiceOutage: 'ServiceOutage' }))
jest.mock('../features/pairing/ManualPairing', () => 'ManualPairingCode')
jest.mock('../features/pairing/PairingConfirmation', () => 'PairingConfirmation')
jest.mock('../features/service-notice/ServiceNoticeScreen', () => ({ ServiceNoticeScreen: 'ServiceNoticeScreen' }))
jest.mock('../features/services/ServiceLoginScreen', () => ({ ServiceLoginScreen: 'ServiceLoginScreen' }))
jest.mock('../features/settings/AutoLockScreen', () => ({ AutoLockScreen: 'AutoLockScreen' }))
jest.mock('../features/settings/ForgetAllPairingsScreen', () => ({
  ForgetAllPairingsScreen: 'ForgetAllPairingsScreen',
}))
jest.mock('../features/settings/MainPrivacyPolicyScreen', () => ({
  MainPrivacyPolicyScreen: 'MainPrivacyPolicyScreen',
}))
jest.mock('../features/settings/MainSettingsScreen', () => ({ MainSettingsScreen: 'MainSettingsScreen' }))
jest.mock('../features/webview/WebViewScreen', () => ({ WebViewScreen: 'WebViewScreen' }))

describe('MainStack', () => {
  let mockNavigation: { dispatch: (...args: any[]) => void; navigate: (...args: any[]) => void }

  beforeEach(() => {
    capturedNavigationListener = undefined
    jest.clearAllMocks()
    mockNavigation = useNavigation() as typeof mockNavigation
    jest.mocked(Bifold.useDefaultStackOptions).mockReturnValue({} as any)
    jest.mocked(Bifold.useTheme).mockReturnValue({ ColorPalette: { brand: { primaryBackground: '#FFFFFF' } } } as any)
    mockOverlayUp.mockReturnValue(false)
    jest.mocked(Bifold.useTour).mockReturnValue({ currentStep: undefined } as any)
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as any)
    jest.mocked(Bifold.useStore).mockReturnValue([{ bcsc: {} }, jest.fn()] as any)
    jest.mocked(Bifold.testIdWithKey).mockImplementation((key: string) => key)
    jest.mocked(PairingModule.usePairingService).mockReturnValue(makePairingService() as any)
    jest.mocked(PairingModule.pairingPayloadToServiceLoginParams).mockReturnValue({ pairingCode: 'code' } as any)
    jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: true, decidesHomeCard: true })
    jest.mocked(useServerStatus).mockReturnValue({ hasChecked: true } as any)
    jest.mocked(useVerificationState).mockReturnValue({ isVerified: true } as any)
  })

  const queryLoadingScreens = (view: ReturnType<typeof render>) => view.UNSAFE_queryAllByType('LoadingScreen' as any)

  // The stack's own loading view, inside its card; it shows the waiting screen only once revealed
  const queryStackLoadingViews = (view: ReturnType<typeof render>) => view.queryAllByTestId(TestIds.main.loadingGate)

  const queryWaitingScreens = (view: ReturnType<typeof render>) =>
    view.UNSAFE_queryAllByType('WaitingScreenContent' as any)

  // The mocked Stack.Navigator instance, read from the mock module at call time (not
  // captured inside the jest.mock factory, which runs before this file's own module body).
  const queryNavigators = (view: ReturnType<typeof render>) =>
    view.UNSAFE_queryAllByType(jest.requireMock('@react-navigation/stack').Navigator)

  const queryScreenNames = (view: ReturnType<typeof render>): string[] =>
    view.UNSAFE_queryAllByType(jest.requireMock('@react-navigation/stack').Screen).map((screen) => screen.props.name)

  it('renders correctly', () => {
    const { toJSON } = render(<MainStack />)
    expect(toJSON()).toMatchSnapshot()
  })

  it('navigates to ServiceLogin when pairing service emits a navigation request', () => {
    render(<MainStack />)

    const params = { serviceTitle: 'My Service', pairingCode: 'abc123' }
    capturedNavigationListener!({ screen: BCSCScreens.ServiceLogin, params })

    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.ServiceLogin, params)
  })

  it('does not navigate when pairing service emits a non-ServiceLogin screen', () => {
    render(<MainStack />)
    capturedNavigationListener!({ screen: 'SomeOtherScreen' as any, params: {} as any })

    expect(mockNavigation.navigate).not.toHaveBeenCalled()
  })

  it('unsubscribes from pairing navigation requests on unmount', () => {
    const { unmount } = render(<MainStack />)
    unmount()

    expect(mockUnsubscribe).toHaveBeenCalled()
  })

  describe('pairing requests while the account loads', () => {
    it('does not listen for pairing requests while the account loads, so they are buffered', () => {
      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: true } as any)

      render(<MainStack />)

      expect(mockOnNavigationRequest).not.toHaveBeenCalled()
      expect(mockProcessPendingPairing).not.toHaveBeenCalled()
    })

    it('listens, then processes the buffered request, once the account has loaded', () => {
      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: true } as any)
      const view = render(<MainStack />)

      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: false } as any)
      view.rerender(<MainStack />)

      expect(mockOnNavigationRequest).toHaveBeenCalledTimes(1)
      expect(mockProcessPendingPairing).toHaveBeenCalledTimes(1)
      // Processing first would emit to nobody and drop the request
      expect(mockOnNavigationRequest.mock.invocationCallOrder[0]).toBeLessThan(
        mockProcessPendingPairing.mock.invocationCallOrder[0]
      )
    })

    it('unsubscribes when the account starts loading again', () => {
      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: false } as any)
      const view = render(<MainStack />)

      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: true } as any)
      view.rerender(<MainStack />)

      expect(mockUnsubscribe).toHaveBeenCalled()
    })

    afterEach(() => {
      jest.mocked(useBCSCAccount).mockReturnValue({ isLoadingAccount: false } as any)
    })
  })

  it('calls pairingPayloadToServiceLoginParams when there is a valid pending pairing', () => {
    const payload: PairingPayload = { serviceTitle: 'My Service', pairingCode: 'abc123', source: 'manual' }
    mockConsumePendingPairing.mockReturnValue(payload)

    render(<MainStack />)

    expect(PairingModule.pairingPayloadToServiceLoginParams).toHaveBeenCalledWith(payload)
  })

  it('calls pairingPayloadToServiceLoginParams for a deep-link pending pairing (cold start)', () => {
    const payload: PairingPayload = { serviceTitle: 'My Service', pairingCode: 'abc123', source: 'deep-link' }
    mockConsumePendingPairing.mockReturnValue(payload)

    render(<MainStack />)

    expect(PairingModule.pairingPayloadToServiceLoginParams).toHaveBeenCalledWith(payload)
  })

  it('logs an error and skips pairingPayloadToServiceLoginParams when pending pairing is missing fields', () => {
    mockConsumePendingPairing.mockReturnValue({ serviceTitle: null, pairingCode: null } as unknown as PairingPayload)

    render(<MainStack />)

    expect(mockLogger.error).toHaveBeenCalled()
    expect(PairingModule.pairingPayloadToServiceLoginParams).not.toHaveBeenCalled()
  })

  it('does not call pairingPayloadToServiceLoginParams when there is no pending pairing', () => {
    mockConsumePendingPairing.mockReturnValue(null)

    render(<MainStack />)

    expect(PairingModule.pairingPayloadToServiceLoginParams).not.toHaveBeenCalled()
  })

  it('registers VerificationSuccess for an unverified user, who opens it from the Home "Verified" card', () => {
    jest.mocked(useVerificationState).mockReturnValue({ isVerified: false } as any)

    expect(queryScreenNames(render(<MainStack />))).toContain(BCSCScreens.VerificationSuccess)
  })

  it('stops registering VerificationSuccess once the user is verified', () => {
    // This stack inherits the outgoing navigator's state when the record is saved. React Navigation only
    // drops VerificationSuccess from that state if the route no longer exists here; while it was always
    // registered, pressing Continue from the Home "Verified" card left the user on the screen (#4719).
    const screenNames = queryScreenNames(render(<MainStack />))

    expect(screenNames).not.toContain(BCSCScreens.VerificationSuccess)
    expect(screenNames).toContain(BCSCScreens.MainSettings)
  })

  it('registers the transfer scan lockout, where the Home scanner sends a rate-limited scan', () => {
    const view = render(<MainStack />)
    const screens = view.UNSAFE_queryAllByType(jest.requireMock('@react-navigation/stack').Screen)
    const lockout = screens.find((screen) => screen.props.name === BCSCScreens.TransferScanLockout)

    expect(queryScreenNames(view)).toContain(BCSCScreens.TransferScanLockout)
    expect(lockout?.props.component).toBe('TransferScanLockoutScreen')
  })

  // Bifold's Connection screen reads the agent as it renders and throws without one
  it('registers ConnectionLoading behind the agent gate', () => {
    const screens = render(<MainStack />).UNSAFE_queryAllByType(jest.requireMock('@react-navigation/stack').Screen)
    const connectionLoading = screens.find((screen) => screen.props.name === BCSCScreens.ConnectionLoading)

    expect(connectionLoading?.props.component).toEqual({ gated: ConnectionLoadingScreen })
  })

  it("registers Bifold's proof-request stack, where a proof request's Change credential link opens the picker", () => {
    expect(queryScreenNames(render(<MainStack />))).toContain(Bifold.Stacks.ProofRequestsStack)
  })

  // The root slides this stack in with the global overlay down, so its loading states stay inside its card
  describe('loading inside the card', () => {
    it('replaces the stack with its own loading view while the account is still loading', () => {
      jest.mocked(useBCSCAccount).mockReturnValueOnce({ isLoadingAccount: true } as any)

      const view = render(<MainStack />)

      // Replace, not overlay: the navigator has to unmount here so it drops any navigation state it
      // inherits. Overlaying it stranded users on VerificationSuccess.
      expect(queryNavigators(view)).toHaveLength(0)
      expect(queryStackLoadingViews(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(0)
    })

    it('holds its own loading view over the stack while system checks are still settling', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })

      const view = render(<MainStack />)

      // Overlay, not replace: the checks navigate to screens registered in this navigator (terms of
      // use, device invalidated, reverify), and a navigate() with no navigator mounted is dropped.
      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(0)
    })

    it('hides the covered stack from assistive technology, and not the loading view over it', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })

      const [card, loadingView] = render(<MainStack />).toJSON() as any[]

      expect(card).toMatchObject({ type: 'View', props: { importantForAccessibility: 'no-hide-descendants' } })
      expect(loadingView).toMatchObject({
        type: 'View',
        props: { testID: TestIds.main.loadingGate, accessible: true, accessibilityViewIsModal: true },
      })
    })

    it('shows the waiting screen only once the wait outlasts the root slide', () => {
      jest.useFakeTimers()
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })

      try {
        const view = render(<MainStack />)
        expect(queryWaitingScreens(view)).toHaveLength(0)

        act(() => {
          jest.advanceTimersByTime(STACK_LOADING_REVEAL_DELAY_MS)
        })

        expect(queryWaitingScreens(view)).toHaveLength(1)
        expect(queryWaitingScreens(view)[0].props.message).toBe('BCSC.Loading.AppStartup')
      } finally {
        jest.useRealTimers()
      }
    })

    it('drops its loading view once the system checks have settled', () => {
      expect(queryStackLoadingViews(render(<MainStack />))).toHaveLength(0)
    })

    it('paints the stack at once when the batch cannot change the Home card, and lets it settle after', () => {
      // A fresh skip: the unverified batch is the Terms of Use fetch, which navigates over Home if it fails
      jest.mocked(useVerificationState).mockReturnValue({ isVerified: false } as any)
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: false })

      const view = render(<MainStack />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })

    it('paints Home at once for a verified batch the root slides in, after verifying mid-session', () => {
      // A fresh verification carries no card event for the id-token checks to act on
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: false })

      const view = render(<MainStack />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })

    it('releases its loading view when the system checks never settle', () => {
      jest.useFakeTimers()
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })

      try {
        const view = render(<MainStack />)
        expect(queryStackLoadingViews(view)).toHaveLength(1)

        act(() => {
          jest.advanceTimersByTime(SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS)
        })

        expect(queryStackLoadingViews(view)).toHaveLength(0)
      } finally {
        jest.useRealTimers()
      }
    })

    // Screens under this stack (Services tab, ServiceLogin, pairing, settings) gate solely on
    // isAvailable, which fails open (true) until the first check completes — so this stack must not
    // render underneath until that initial fetch has resolved, or a real outage could go unnoticed.
    it('holds its loading view over the stack while the initial server-status check is still pending', () => {
      jest.mocked(useServerStatus).mockReturnValue({ hasChecked: false } as any)

      expect(queryStackLoadingViews(render(<MainStack />))).toHaveLength(1)
    })

    it('drops its loading view once the initial server-status check has resolved', () => {
      jest.mocked(useServerStatus).mockReturnValue({ hasChecked: true } as any)

      expect(queryStackLoadingViews(render(<MainStack />))).toHaveLength(0)
    })

    it('releases its loading view when the server-status check never settles', () => {
      jest.useFakeTimers()
      jest.mocked(useServerStatus).mockReturnValue({ hasChecked: false } as any)

      try {
        const view = render(<MainStack />)
        expect(queryStackLoadingViews(view)).toHaveLength(1)

        act(() => {
          jest.advanceTimersByTime(SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS)
        })

        expect(queryStackLoadingViews(view)).toHaveLength(0)
      } finally {
        jest.useRealTimers()
      }
    })
  })

  // A cold start, or a route change hidden by a loader: the startup overlay must stay continuous
  describe('with the global loading overlay already up at mount', () => {
    beforeEach(() => {
      mockOverlayUp.mockReturnValue(true)
    })

    it('extends the overlay instead of showing its own view while the account loads', () => {
      jest.mocked(useBCSCAccount).mockReturnValueOnce({ isLoadingAccount: true } as any)

      const view = render(<MainStack />)

      expect(view.toJSON()).toMatchObject({ type: 'LoadingScreen', props: { message: 'BCSC.Loading.AppStartup' } })
      expect(queryNavigators(view)).toHaveLength(0)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })

    it('extends the overlay instead of showing its own view while system checks settle', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })

      const view = render(<MainStack />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)[0].props.message).toBe('BCSC.Loading.AppStartup')
      expect(queryStackLoadingViews(view)).toHaveLength(0)
      // The provider hides the tree, so the card is left to the tour
      const [card] = view.toJSON() as any[]
      expect(card).toMatchObject({ type: 'View', props: { importantForAccessibility: 'auto' } })
    })

    it('does not hold the overlay for a batch that cannot change the Home card', () => {
      jest.mocked(useVerificationState).mockReturnValue({ isVerified: false } as any)
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: false })

      const view = render(<MainStack />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(0)
    })

    it('holds the overlay for a verified batch, whose id-token checks can deactivate the card', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: false })

      const view = render(<MainStack />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(1)
    })

    it('keeps extending the overlay once it drops, rather than switching views mid-wait', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: true })
      const view = render(<MainStack />)

      mockOverlayUp.mockReturnValue(false)
      view.rerender(<MainStack />)

      expect(queryLoadingScreens(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })
  })

  // A verified session's first Home: the root cuts to the stack with the overlay down, and nothing slides
  describe('when the root cut to it', () => {
    it('raises the overlay instead of showing its own view while the account loads', () => {
      jest.mocked(useBCSCAccount).mockReturnValueOnce({ isLoadingAccount: true } as any)

      const view = render(<MainStack enteredByCut />)

      expect(view.toJSON()).toMatchObject({ type: 'LoadingScreen', props: { message: 'BCSC.Loading.AppStartup' } })
      expect(queryNavigators(view)).toHaveLength(0)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })

    it('keeps the overlay once the route has entered, rather than switching views mid-wait', () => {
      jest
        .mocked(useBCSCAccount)
        .mockReturnValueOnce({ isLoadingAccount: true } as any)
        .mockReturnValueOnce({ isLoadingAccount: true } as any)
      const view = render(<MainStack enteredByCut />)

      // The root's options settle on animated once the route has entered
      view.rerender(<MainStack enteredByCut={false} />)

      expect(queryLoadingScreens(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })

    it('waits for the verified batch, so an expiry IAS reported since the last session never shows an active card', () => {
      jest.mocked(useSystemChecks).mockReturnValue({ hasSettled: false, decidesHomeCard: false })

      const view = render(<MainStack enteredByCut />)

      expect(queryNavigators(view)).toHaveLength(1)
      expect(queryLoadingScreens(view)).toHaveLength(1)
      expect(queryStackLoadingViews(view)).toHaveLength(0)
    })
  })
})
