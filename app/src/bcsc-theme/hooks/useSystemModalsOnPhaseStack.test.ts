import { BCSCModals, BCSCScreens, BCSCStacks } from '@/bcsc-theme/types/navigators'
import * as Bifold from '@bifold/core'
import NetInfo from '@react-native-community/netinfo'
import * as Navigation from '@react-navigation/native'
import { NavigationState } from '@react-navigation/native'
import { renderHook, waitFor } from '@testing-library/react-native'
import { useBCSCApiClientState } from './useBCSCApiClient'
import { useSystemModalsOnPhaseStack } from './useSystemModalsOnPhaseStack'

jest.mock('@bifold/core')
jest.mock('./useBCSCApiClient', () => ({ useBCSCApiClientState: jest.fn() }))

// The root registers one route, the phase; a phase stack's own state is absent until something navigates in it
const root = (name: string, key = name, state?: NavigationState) =>
  ({ index: 0, routeNames: [name], routes: [{ name, key, state }] }) as unknown as NavigationState

const setup = ({ online = true, isClockSkewed = false } = {}) => {
  let state: NavigationState = root(BCSCScreens.RootLoading)
  let onState = () => {}
  const navigation = {
    navigate: jest.fn(),
    canGoBack: jest.fn(() => true),
    goBack: jest.fn(),
    getState: () => state,
    addListener: jest.fn((_event: string, listener: () => void) => {
      onState = listener
      return jest.fn()
    }),
  }
  jest.spyOn(Navigation, 'useNavigation').mockReturnValue(navigation as any)
  jest.mocked(Bifold.useStore).mockReturnValue([{}, jest.fn()] as any)
  jest.mocked(Bifold.useServices).mockReturnValue([new Bifold.MockLogger()] as any)
  jest.mocked(useBCSCApiClientState).mockReturnValue({
    client: { isClockSkewed, clockSkewSeconds: isClockSkewed ? 3600 : 0 },
  } as any)
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: online, isInternetReachable: online } as any)

  renderHook(() => useSystemModalsOnPhaseStack())

  const changeState = (next: NavigationState) => {
    state = next
    onState()
  }

  return { navigation, changeState }
}

describe('useSystemModalsOnPhaseStack', () => {
  it('waits out the Loading route, then shows the no internet modal on the phase stack', async () => {
    const { navigation, changeState } = setup({ online: false })

    changeState(root(BCSCScreens.RootLoading))
    expect(NetInfo.fetch).not.toHaveBeenCalled()

    changeState(root(BCSCStacks.Auth))
    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.InternetDisconnected))
  })

  it('shows the clock screen on the phase stack while the clock is off', async () => {
    const { navigation, changeState } = setup({ isClockSkewed: true })

    changeState(root(BCSCStacks.Onboarding))

    await waitFor(() => expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.ClockSkew))
  })

  it('shows nothing when online with the clock in sync', async () => {
    const { navigation, changeState } = setup()

    changeState(root(BCSCStacks.Main))

    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))
    expect(navigation.navigate).not.toHaveBeenCalled()
  })

  it('checks each phase stack once, so a screen opened over a modal does not bring it back', async () => {
    const { changeState } = setup({ isClockSkewed: true })

    changeState(root(BCSCStacks.Main, 'main'))
    changeState(root(BCSCStacks.Main, 'main'))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(1))

    changeState(root(BCSCStacks.Verify, 'verify'))
    await waitFor(() => expect(NetInfo.fetch).toHaveBeenCalledTimes(2))
  })
})
