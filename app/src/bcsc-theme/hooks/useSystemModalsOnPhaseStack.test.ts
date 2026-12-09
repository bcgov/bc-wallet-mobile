import { ServerStatusResponseData } from '@/bcsc-theme/api/hooks/useConfigApi'
import { BCSCModals, BCSCScreens } from '@/bcsc-theme/types/navigators'
import * as Bifold from '@bifold/core'
import NetInfo from '@react-native-community/netinfo'
import * as Navigation from '@react-navigation/native'
import { NavigationState } from '@react-navigation/native'
import { renderHook, waitFor } from '@testing-library/react-native'
import { useServerStatus } from '../contexts/ServerStatusContext'
import { useSystemModalsOnPhaseStack } from './useSystemModalsOnPhaseStack'

jest.mock('@bifold/core')
jest.mock('../contexts/ServerStatusContext', () => ({ useServerStatus: jest.fn() }))

// The container's state is the mounted phase stack's; every phase stack registers the system modals
const phaseStack = (key: string, ...afterHome: string[]) =>
  ({
    key,
    index: afterHome.length,
    routeNames: [BCSCScreens.Home, BCSCScreens.MainWebView, BCSCModals.InternetDisconnected, BCSCModals.ClockSkew],
    routes: [BCSCScreens.Home, ...afterHome].map((name) => ({ name, key: `${name}-key` })),
  }) as unknown as NavigationState

const serverStatus = (skewSeconds: number) =>
  ({
    serverTimestamp: new Date(Date.UTC(2026, 11, 9, 12, 0, skewSeconds)),
    deviceTimestamp: new Date(Date.UTC(2026, 11, 9, 12, 0, 0)),
  }) as ServerStatusResponseData

const setup = ({ online = true, skewSeconds = 0 } = {}) => {
  // The startup LoadingScreen is not a navigator, so there is no state
  let state: NavigationState | undefined
  let onState = () => {}
  const navigation = {
    navigate: jest.fn(),
    canGoBack: jest.fn(() => true),
    goBack: jest.fn(),
    dispatch: jest.fn(),
    getState: () => state,
    addListener: jest.fn((_event: string, listener: () => void) => {
      onState = listener
      return jest.fn()
    }),
  }
  jest.spyOn(Navigation, 'useNavigation').mockReturnValue(navigation as any)
  jest.mocked(Bifold.useStore).mockReturnValue([{}, jest.fn()] as any)
  jest.mocked(Bifold.useServices).mockReturnValue([new Bifold.MockLogger()] as any)
  jest.mocked(useServerStatus).mockReturnValue({ serverStatus: serverStatus(skewSeconds) } as any)
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: online, isInternetReachable: online } as any)

  const hook = renderHook(() => useSystemModalsOnPhaseStack())

  const changeState = (next: NavigationState | undefined) => {
    state = next
    onState()
  }

  const receiveServerStatus = (nextSkewSeconds: number) => {
    jest.mocked(useServerStatus).mockReturnValue({ serverStatus: serverStatus(nextSkewSeconds) } as any)
    hook.rerender({})
  }

  return { navigation, changeState, receiveServerStatus }
}

describe('useSystemModalsOnPhaseStack', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('waits out the LoadingScreen, then shows the no internet modal on the phase stack', async () => {
    const { navigation, changeState } = setup({ online: false })

    changeState(undefined)
    expect(NetInfo.fetch).not.toHaveBeenCalled()

    changeState(phaseStack('auth'))
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.InternetDisconnected))
  })

  it('shows the clock screen on the phase stack while the clock is off', async () => {
    const { navigation, changeState } = setup({ skewSeconds: 3600 })

    changeState(phaseStack('onboarding'))

    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.ClockSkew))
  })

  it('shows nothing when online with the clock in sync', async () => {
    const { navigation, changeState } = setup()

    changeState(phaseStack('main'))

    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))
    expect(navigation.navigate).not.toHaveBeenCalled()
  })

  it('checks each phase stack once, so a screen opened over a modal does not bring it back', async () => {
    const { changeState } = setup({ skewSeconds: 3600 })

    changeState(phaseStack('main'))
    changeState(phaseStack('main'))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))

    changeState(phaseStack('verify'))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(2))
  })

  it('closes the clock screen on returning from help, when the clock was fixed while help was open', async () => {
    const { navigation, changeState, receiveServerStatus } = setup({ skewSeconds: 3600 })
    changeState(phaseStack('main', BCSCModals.ClockSkew, BCSCScreens.MainWebView))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))

    receiveServerStatus(0)
    expect(navigation.dispatch).not.toHaveBeenCalled()

    changeState(phaseStack('main', BCSCModals.ClockSkew))

    expect(navigation.dispatch).toHaveBeenCalledWith({
      type: 'GO_BACK',
      source: `${BCSCModals.ClockSkew}-key`,
      target: 'main',
    })
  })

  it('does not reopen the clock screen over help when the clock is still off', async () => {
    const { navigation, changeState, receiveServerStatus } = setup({ skewSeconds: 3600 })
    changeState(phaseStack('main', BCSCModals.ClockSkew, BCSCScreens.MainWebView))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))

    receiveServerStatus(3600)
    changeState(phaseStack('main', BCSCModals.ClockSkew, BCSCScreens.MainWebView))

    expect(navigation.navigate).not.toHaveBeenCalled()
    expect(navigation.dispatch).not.toHaveBeenCalled()
  })

  it('closes the clock screen on returning from Settings after auto-lock moved it to the Auth stack', async () => {
    // useInitialRouteUnderSystemModals has put Auth's initial route back under the inherited clock screen
    const { navigation, changeState, receiveServerStatus } = setup({ skewSeconds: 3600 })
    changeState(phaseStack('auth', BCSCModals.ClockSkew))

    receiveServerStatus(0)

    await waitFor(() =>
      expect(navigation.dispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        source: `${BCSCModals.ClockSkew}-key`,
        target: 'auth',
      })
    )
  })

  it('closes the clock screen when a new server status shows the clock is fixed', async () => {
    const { navigation, changeState, receiveServerStatus } = setup({ skewSeconds: 3600 })
    changeState(phaseStack('main', BCSCModals.ClockSkew))

    receiveServerStatus(0)

    await waitFor(() =>
      expect(navigation.dispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        source: `${BCSCModals.ClockSkew}-key`,
        target: 'main',
      })
    )
  })
})
