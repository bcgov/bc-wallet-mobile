import { BCSCModals, BCSCScreens } from '@/bcsc-theme/types/navigators'
import * as Navigation from '@react-navigation/native'
import { NavigationState } from '@react-navigation/native'
import { renderHook } from '@testing-library/react-native'
import { useInitialRouteUnderSystemModals } from './useInitialRouteUnderSystemModals'

const authStack = (...routeNames: string[]) =>
  ({
    key: 'stack-auth',
    index: routeNames.length - 1,
    routeNames: [BCSCScreens.AccountLanding, BCSCModals.ClockSkew],
    routes: routeNames.map((name) => ({ name, key: `${name}-key` })),
  }) as unknown as NavigationState

const setup = (initialState: NavigationState | undefined) => {
  let state = initialState
  let onState = () => {}
  const navigation = {
    dispatch: jest.fn(),
    getState: () => state,
    addListener: jest.fn((_event: string, listener: () => void) => {
      onState = listener
      return jest.fn()
    }),
  }
  jest.spyOn(Navigation, 'useNavigation').mockReturnValue(navigation as any)

  renderHook(() => useInitialRouteUnderSystemModals(BCSCScreens.AccountLanding))

  const changeState = (next: NavigationState) => {
    state = next
    onState()
  }

  return { navigation, changeState }
}

const restoreUnderClockSkew = {
  type: 'RESET',
  payload: {
    index: 1,
    routes: [{ name: BCSCScreens.AccountLanding }, { name: BCSCModals.ClockSkew, key: `${BCSCModals.ClockSkew}-key` }],
  },
  target: 'stack-auth',
}

describe('useInitialRouteUnderSystemModals', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('restores the initial route when the stack mounts holding only an inherited modal', () => {
    const { navigation } = setup(authStack(BCSCModals.ClockSkew))

    expect(navigation.dispatch).toHaveBeenCalledWith(restoreUnderClockSkew)
  })

  it('restores it when the inherited state arrives after the stack mounts', () => {
    const { navigation, changeState } = setup(undefined)
    expect(navigation.dispatch).not.toHaveBeenCalled()

    changeState(authStack(BCSCModals.ClockSkew))

    expect(navigation.dispatch).toHaveBeenCalledWith(restoreUnderClockSkew)
  })
})
