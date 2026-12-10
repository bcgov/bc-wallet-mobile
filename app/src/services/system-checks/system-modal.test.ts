import { BCSCModals, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { NavigationState } from '@react-navigation/native'
import { openSystemModal, restoreInitialRoute } from './system-modal'

const authStack = (...routeNames: string[]) =>
  ({
    key: 'stack-auth',
    index: routeNames.length - 1,
    routeNames: [BCSCScreens.AccountLanding, BCSCScreens.AuthWebView, BCSCModals.ClockSkew],
    routes: routeNames.map((name) => ({ name, key: `${name}-key` })),
  }) as unknown as NavigationState

const createNavigation = (state: NavigationState | undefined) => ({
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
  dispatch: jest.fn(),
  getState: jest.fn(() => state),
})

describe('restoreInitialRoute', () => {
  it('puts the initial route back under a system modal inherited from the previous phase', () => {
    // Auto-lock swapped Main for Auth while the clock screen was open: it is all Auth kept
    const navigation = createNavigation(authStack(BCSCModals.ClockSkew))

    restoreInitialRoute(navigation, BCSCScreens.AccountLanding)

    expect(navigation.dispatch).toHaveBeenCalledWith({
      type: 'RESET',
      payload: {
        index: 1,
        routes: [
          { name: BCSCScreens.AccountLanding },
          { name: BCSCModals.ClockSkew, key: `${BCSCModals.ClockSkew}-key` },
        ],
      },
      target: 'stack-auth',
    })
  })

  it('leaves a stack that has a screen under the modal', () => {
    const navigation = createNavigation(authStack(BCSCScreens.AccountLanding, BCSCModals.ClockSkew))

    restoreInitialRoute(navigation, BCSCScreens.AccountLanding)

    expect(navigation.dispatch).not.toHaveBeenCalled()
  })

  it("leaves another stack's state that does not register the initial route", () => {
    const navigation = createNavigation(authStack(BCSCModals.ClockSkew))

    restoreInitialRoute(navigation, BCSCScreens.OnboardingIntro)

    expect(navigation.dispatch).not.toHaveBeenCalled()
  })

  it('does nothing on the startup LoadingScreen', () => {
    const navigation = createNavigation(undefined)

    restoreInitialRoute(navigation, BCSCScreens.AccountLanding)

    expect(navigation.dispatch).not.toHaveBeenCalled()
  })

  it('leaves the partial state a screen reset leaves behind', () => {
    // What the container holds after CommonActions.reset({ index: 0, routes: [...] }): no key or routeNames
    const navigation = createNavigation({
      index: 0,
      routes: [{ name: BCSCScreens.VerificationMethodSelection }],
    } as unknown as NavigationState)

    restoreInitialRoute(navigation, BCSCScreens.AccountLanding)

    expect(navigation.dispatch).not.toHaveBeenCalled()
  })
})

describe('openSystemModal', () => {
  it('does not open the modal over help opened from it, which would pop help', () => {
    const navigation = createNavigation(
      authStack(BCSCScreens.AccountLanding, BCSCModals.ClockSkew, BCSCScreens.AuthWebView)
    )

    openSystemModal(navigation, BCSCModals.ClockSkew)

    expect(navigation.navigate).not.toHaveBeenCalled()
  })
})
