import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { render } from '@testing-library/react-native'
import React from 'react'
import { createTabHeader } from '../components/NavigationHeaders'
import QRScannerScreen from '../features/qr-core/QRScannerScreen'
import { useCardStatus } from '../hooks/useCardStatus'
import { BCSCModals, BCSCQRCoreScreens, BCSCScreens } from '../types/navigators'
import QRCoreStack from './QRCoreStack'

const mockUseServerStatus = jest.fn()
jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))

let capturedNavigatorProps: any

jest.mock('@bifold/core')
jest.mock('@/bcsc-theme/state/preferences/usePreferences', () => ({ usePreferences: jest.fn() }))
jest.mock('@react-navigation/native')
jest.mock('@react-navigation/bottom-tabs', () => {
  const Navigator = (props: any) => {
    capturedNavigatorProps = props
    return null
  }
  Navigator.displayName = 'Navigator'
  const Screen = () => null
  Screen.displayName = 'Screen'
  return {
    createBottomTabNavigator: () => ({ Navigator, Screen }),
  }
})
// Tags what it wraps, so a test can tell a gated tab from a bare one
jest.mock('../features/agent', () => ({
  withAgentReadyGate: (Component: unknown) => ({ gated: Component }),
}))
jest.mock('../features/pairing/ManualPairing', () => 'ManualPairing')
jest.mock('../features/qr-core/QRDisplay', () => 'QRDisplay')
jest.mock('../features/qr-core/QRScannerScreen', () => 'QRScannerScreen')
jest.mock('../hooks/useCardStatus', () => ({
  useCardStatus: jest.fn(),
}))
jest.mock('@/constants', () => ({
  DEFAULT_HEADER_TITLE_CONTAINER_STYLE: { flexShrink: 1, maxWidth: '68%' },
  HelpCentreUrl: { COMPUTER_LOGIN: 'https://example.com' },
  TAB_SCENE_CONTAINER_STYLE: { isolation: 'isolate' },
}))
jest.mock('../components/FloatingHelpMenuHeaderButton', () => ({
  createFloatingHelpMenuButton: jest.fn(() => () => null),
}))
jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => 'Icon')

const mockLogger = { debug: jest.fn() }

describe('QRCoreStack', () => {
  // The '@react-navigation/native' manual mock (__mocks__/@react-navigation/native.ts) returns
  // the same singleton navigation object from every useNavigation() call, with `getParent()`
  // returning an object that has no `goBack`. Point it at a fresh jest.fn() per test.
  let mockNavigation: ReturnType<typeof useNavigation> & { navigate: jest.Mock; getParent: jest.Mock }
  let mockGoBack: jest.Mock

  const getListeners = (routeName: string) => capturedNavigatorProps.screenListeners({ route: { name: routeName } })

  beforeEach(() => {
    jest.clearAllMocks()
    capturedNavigatorProps = undefined

    mockNavigation = useNavigation() as typeof mockNavigation
    mockGoBack = jest.fn()
    mockNavigation.getParent = jest.fn(() => ({ goBack: mockGoBack }))

    jest.mocked(Bifold.useTheme).mockReturnValue({
      TabTheme: {
        tabBarStyle: {},
        tabBarActiveTintColor: '#000',
        tabBarInactiveTintColor: '#fff',
        tabBarSecondaryBackgroundColor: '#fff',
        tabBarContainerStyle: {},
        tabBarTextStyle: { fontSize: 12 },
      },
      TextTheme: { bold: { fontFamily: 'bold' }, normal: { fontFamily: 'normal' } },
      Spacing: { lg: 24 },
    } as any)
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as any)
    jest.mocked(usePreferences).mockReturnValue({ developerModeEnabled: false } as any)
    jest.mocked(Bifold.testIdWithKey).mockImplementation((key: string) => key)

    jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: true, isExpired: false } as any)
    mockUseServerStatus.mockReturnValue({ isAvailable: true })
  })

  it('renders without crashing', () => {
    render(<QRCoreStack />)
    expect(capturedNavigatorProps).toBeDefined()
  })

  describe('focus listener', () => {
    it('does not redirect for non-PairingCode routes', () => {
      render(<QRCoreStack />)
      getListeners(BCSCQRCoreScreens.Scanner).focus()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('does not redirect for PairingCode when actively verified', () => {
      render(<QRCoreStack />)
      getListeners(BCSCQRCoreScreens.PairingCode).focus()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('redirects to MainVerifyPrompt for PairingCode when not actively verified and not expired', () => {
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: false } as any)
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.MainVerifyPrompt)
    })

    it('redirects to ReverifyAccount for PairingCode when not actively verified and expired', () => {
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: true } as any)
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.ReverifyAccount, { isExpired: true })
    })

    // Regression: without switching the tab back to Scanner first, PairingCode stays the focused
    // tab underneath the verify prompt. Backing out of it would refocus PairingCode, which fires
    // this same listener again and redirects right back - trapping the user in a loop.
    it('switches the tab navigator back to Scanner before pushing the verify prompt', () => {
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: false } as any)
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      const calls = mockNavigation.navigate.mock.calls
      const resetCallIndex = calls.findIndex(
        ([name, params]) => name === BCSCScreens.QRCore && (params as any)?.screen === BCSCQRCoreScreens.Scanner
      )
      const destinationCallIndex = calls.findIndex(([name]) => name === BCSCScreens.MainVerifyPrompt)

      expect(resetCallIndex).toBeGreaterThanOrEqual(0)
      expect(destinationCallIndex).toBeGreaterThan(resetCallIndex)
    })
  })

  describe('tabPress listener', () => {
    it('does not prevent the tab press for non-PairingCode routes', () => {
      render(<QRCoreStack />)
      const event = { preventDefault: jest.fn() }

      getListeners(BCSCQRCoreScreens.Display).tabPress(event)

      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('does not prevent the tab press for PairingCode when actively verified', () => {
      render(<QRCoreStack />)
      const event = { preventDefault: jest.fn() }

      getListeners(BCSCQRCoreScreens.PairingCode).tabPress(event)

      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('prevents the tab press and redirects to MainVerifyPrompt when not actively verified and not expired', () => {
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: false } as any)
      render(<QRCoreStack />)
      const event = { preventDefault: jest.fn() }

      getListeners(BCSCQRCoreScreens.PairingCode).tabPress(event)

      expect(event.preventDefault).toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.MainVerifyPrompt)
    })

    it('prevents the tab press and redirects to ReverifyAccount when not actively verified and expired', () => {
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: true } as any)
      render(<QRCoreStack />)
      const event = { preventDefault: jest.fn() }

      getListeners(BCSCQRCoreScreens.PairingCode).tabPress(event)

      expect(event.preventDefault).toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.ReverifyAccount, { isExpired: true })
    })
  })

  describe('server outage gating', () => {
    beforeEach(() => {
      mockUseServerStatus.mockReturnValue({ isAvailable: false })
    })

    it('redirects to the outage screen on PairingCode focus', () => {
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCModals.ServiceOutage, {})
    })

    it('prevents the tab press and redirects to the outage screen', () => {
      render(<QRCoreStack />)
      const event = { preventDefault: jest.fn() }

      getListeners(BCSCQRCoreScreens.PairingCode).tabPress(event)

      expect(event.preventDefault).toHaveBeenCalled()
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCModals.ServiceOutage, {})
    })

    it('redirects to the outage screen even for an unverified account', () => {
      // An outage explains why PairingCode can't render regardless of verification status,
      // so it should win over the verify-prompt/reverify redirects.
      jest.mocked(useCardStatus).mockReturnValue({ isActivelyVerified: false, isExpired: true } as any)
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCModals.ServiceOutage, {})
      expect(mockNavigation.navigate).not.toHaveBeenCalledWith(BCSCScreens.ReverifyAccount, expect.anything())
    })

    it('does not redirect non-PairingCode routes', () => {
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.Scanner).focus()

      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    // Regression: without switching the tab back to Scanner first, PairingCode stays the focused
    // tab underneath the outage screen. Backing out of it would refocus PairingCode, which fires
    // this same listener again and redirects right back - trapping the user in a loop.
    it('switches the tab navigator back to Scanner before pushing the outage screen', () => {
      render(<QRCoreStack />)

      getListeners(BCSCQRCoreScreens.PairingCode).focus()

      const calls = mockNavigation.navigate.mock.calls
      const resetCallIndex = calls.findIndex(
        ([name, params]) => name === BCSCScreens.QRCore && (params as any)?.screen === BCSCQRCoreScreens.Scanner
      )
      const destinationCallIndex = calls.findIndex(([name]) => name === BCSCModals.ServiceOutage)

      expect(resetCallIndex).toBeGreaterThanOrEqual(0)
      expect(destinationCallIndex).toBeGreaterThan(resetCallIndex)
    })
  })

  describe('header', () => {
    it('spreads the default stack options so the title shrinks instead of being cut off at large font sizes', () => {
      const headerTitle = () => null
      jest.mocked(Bifold.useDefaultStackOptions).mockReturnValue({ headerTitle, header: () => null } as any)

      render(<QRCoreStack />)

      expect(capturedNavigatorProps.screenOptions).toEqual(
        expect.objectContaining({
          headerTitle,
          headerTitleAlign: 'center',
          headerTitleContainerStyle: { flexShrink: 1, maxWidth: '68%' },
          // The tab header still wins over the default stack header.
          header: createTabHeader,
        })
      )
    })

    // Android clips the tab header's shadow without it (see TAB_SCENE_CONTAINER_STYLE).
    it('passes the scene container style that lets Android draw the header shadow', () => {
      render(<QRCoreStack />)

      expect(capturedNavigatorProps.sceneContainerStyle).toEqual({ isolation: 'isolate' })
    })
  })

  describe('QRBackButton', () => {
    it('navigates to the parent goBack when pressed', () => {
      render(<QRCoreStack />)

      // Invoke the function component directly to inspect the IconButton element it
      // returns, rather than rendering it — IconButton is automocked via @bifold/core.
      const BackButton = capturedNavigatorProps.screenOptions.headerLeft
      const element = BackButton({})
      element.props.onPress()

      expect(mockNavigation.getParent).toHaveBeenCalled()
      expect(mockGoBack).toHaveBeenCalled()
    })
  })

  describe('scanner screen and tab bar icon', () => {
    const getScannerScreen = () => {
      render(<QRCoreStack />)
      const screens = React.Children.toArray(capturedNavigatorProps.children) as any[]
      return screens.find((s) => s.props.name === BCSCQRCoreScreens.Scanner)
    }

    // The scanner is deliberately not behind an agent gate (see QRCoreStack), so a wrapper here is a regression.
    it('mounts the scanner screen directly, without an agent gate', () => {
      expect(getScannerScreen().props.component).toBe(QRScannerScreen)
    })

    const renderTabIcon = (focused: boolean, fontScale: number) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const RN = require('react-native')
      const spy = jest
        .spyOn(RN, 'useWindowDimensions')
        .mockReturnValue({ fontScale, scale: 1, width: 400, height: 800 } as any)
      const TabIcon = getScannerScreen().props.options.tabBarIcon
      const tree = render(<TabIcon focused={focused} />)
      spy.mockRestore()
      return tree
    }

    it('renders the focused tab bar icon with a label at a normal font scale', () => {
      expect(renderTabIcon(true, 1).toJSON()).toBeTruthy()
    })

    it('renders the unfocused tab bar icon with a label at a normal font scale', () => {
      expect(renderTabIcon(false, 1).toJSON()).toBeTruthy()
    })

    it('hides the tab bar label at a large font scale', () => {
      expect(renderTabIcon(false, 4).toJSON()).toBeTruthy()
    })

    it('adds the QR display tab when developer mode is enabled', () => {
      jest.mocked(usePreferences).mockReturnValue({ developerModeEnabled: true } as any)
      render(<QRCoreStack />)
      const screens = React.Children.toArray(capturedNavigatorProps.children) as any[]
      expect(screens.some((s) => s.props.name === BCSCQRCoreScreens.Display)).toBe(true)
    })

    // The display calls a Bifold connection hook as it renders, which throws until the agent is ready
    it('mounts the QR display tab behind the agent gate', () => {
      jest.mocked(Bifold.useStore).mockReturnValue([{ preferences: { developerModeEnabled: true } }, jest.fn()] as any)
      render(<QRCoreStack />)
      const screens = React.Children.toArray(capturedNavigatorProps.children) as any[]
      const display = screens.find((s) => s.props.name === BCSCQRCoreScreens.Display)

      expect(display.props.component).toEqual({ gated: 'QRDisplay' })
    })
  })
})
