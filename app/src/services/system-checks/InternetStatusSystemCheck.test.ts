import { BCSCModals, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { InternetStatusSystemCheck } from '@/services/system-checks/InternetStatusSystemCheck'
import { MockLogger } from '@bifold/core'
import { NavigationState } from '@react-navigation/native'

type Route = { name: string; state?: NavigationState }

// Enough of a stack state for the check: the registered names, the routes and the focused index
const stack = (routeNames: string[], routes: Route[], index = routes.length - 1): NavigationState =>
  ({
    type: 'stack',
    key: `stack-${routeNames[0]}`,
    stale: false,
    index,
    routeNames,
    routes: routes.map((route) => ({ key: `${route.name}-key`, ...route })),
  }) as unknown as NavigationState

// The container's state is the mounted phase stack's, which registers the modal
const mainStack = (...afterHome: string[]) =>
  stack(
    [BCSCScreens.Home, BCSCModals.InternetDisconnected],
    [{ name: BCSCScreens.Home }, ...afterHome.map((name) => ({ name }))]
  )

const createNavigation = (state: NavigationState | undefined) => ({
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
  dispatch: jest.fn(),
  getState: jest.fn(() => state),
})

const createCheck = (navigation: ReturnType<typeof createNavigation>, connected = false) =>
  new InternetStatusSystemCheck(connected, connected ? true : false, navigation, new MockLogger())

describe('InternetStatusSystemCheck', () => {
  describe('runCheck', () => {
    it('passes when connected and the internet is reachable', () => {
      expect(createCheck(createNavigation(undefined), true).runCheck()).toBe(true)
    })

    it('passes when connected and reachability is unknown', () => {
      const check = new InternetStatusSystemCheck(true, null, createNavigation(undefined), new MockLogger())

      expect(check.runCheck()).toBe(true)
    })

    it('fails when disconnected', () => {
      expect(createCheck(createNavigation(undefined)).runCheck()).toBe(false)
    })
  })

  describe('onFail', () => {
    it('shows the modal when the phase stack registers it', () => {
      const navigation = createNavigation(mainStack())

      createCheck(navigation).onFail()

      expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.InternetDisconnected)
    })

    it('does nothing on the startup LoadingScreen, which is not a navigator', () => {
      const navigation = createNavigation(undefined)

      createCheck(navigation).onFail()

      expect(navigation.navigate).not.toHaveBeenCalled()
    })

    it('does nothing when the modal is already on top of the phase stack', () => {
      const navigation = createNavigation(mainStack(BCSCModals.InternetDisconnected))

      createCheck(navigation).onFail()

      expect(navigation.navigate).not.toHaveBeenCalled()
    })
  })

  describe('onSuccess', () => {
    it('dismisses the modal when it is on top of the phase stack', () => {
      const navigation = createNavigation(mainStack(BCSCModals.InternetDisconnected))

      createCheck(navigation, true).onSuccess()

      // Sourced from the modal, or SystemModal blocks it as an Android back button press
      expect(navigation.dispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        source: `${BCSCModals.InternetDisconnected}-key`,
        target: `stack-${BCSCScreens.Home}`,
      })
    })

    it('does not go back when the modal is not visible', () => {
      const navigation = createNavigation(mainStack())

      createCheck(navigation, true).onSuccess()

      expect(navigation.dispatch).not.toHaveBeenCalled()
    })
  })
})
