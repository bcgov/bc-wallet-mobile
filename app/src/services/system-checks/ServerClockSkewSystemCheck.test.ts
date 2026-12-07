import { BCSCModals, BCSCScreens, BCSCStacks } from '@/bcsc-theme/types/navigators'
import { MockLogger } from '@bifold/core'
import { NavigationState } from '@react-navigation/native'
import { TFunction } from 'i18next'
import { ClockReading, ServerClockSkewSystemCheck } from './ServerClockSkewSystemCheck'

const createUtils = () => ({
  logger: new MockLogger(),
  dispatch: jest.fn(),
  translation: jest.fn() as unknown as TFunction,
})

const stack = (routeNames: string[], routes: { name: string; state?: NavigationState }[]): NavigationState =>
  ({
    type: 'stack',
    key: `stack-${routeNames[0]}`,
    stale: false,
    index: routes.length - 1,
    routeNames,
    routes: routes.map((route) => ({ key: `${route.name}-key`, ...route })),
  }) as unknown as NavigationState

// The root registers the current phase only; the clock screen is registered in the phase stack
const mainRoot = (...afterHome: string[]) =>
  stack(
    [BCSCStacks.Main],
    [
      {
        name: BCSCStacks.Main,
        state: stack(
          [BCSCScreens.Home, BCSCModals.ClockSkew],
          [{ name: BCSCScreens.Home }, ...afterHome.map((name) => ({ name }))]
        ),
      },
    ]
  )
const loadingRoot = () => stack([BCSCScreens.RootLoading], [{ name: BCSCScreens.RootLoading }])

const createNavigation = (state: NavigationState | undefined = mainRoot()) => ({
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
  dispatch: jest.fn(),
  getState: jest.fn(() => state),
})

const skewed: ClockReading = { isClockSkewed: true, clockSkewSeconds: -3600 }
const inSync: ClockReading = { isClockSkewed: false, clockSkewSeconds: 120 }

describe('ServerClockSkewSystemCheck', () => {
  describe('runCheck', () => {
    it('fails when the client reads the device clock as skewed', () => {
      expect(new ServerClockSkewSystemCheck(skewed, createNavigation(), createUtils()).runCheck()).toBe(false)
    })

    it('passes when the device clock is within the allowed skew', () => {
      expect(new ServerClockSkewSystemCheck(inSync, createNavigation(), createUtils()).runCheck()).toBe(true)
    })

    it('passes when there is no reading, as nothing is known to be wrong', () => {
      const clock: ClockReading = { isClockSkewed: false, clockSkewSeconds: null }

      expect(new ServerClockSkewSystemCheck(clock, createNavigation(), createUtils()).runCheck()).toBe(true)
    })

    it('reads the clock when it runs, not when it is created', () => {
      const clock: ClockReading = { isClockSkewed: false, clockSkewSeconds: null }
      const systemCheck = new ServerClockSkewSystemCheck(clock, createNavigation(), createUtils())

      clock.isClockSkewed = true
      clock.clockSkewSeconds = 3600

      expect(systemCheck.runCheck()).toBe(false)
    })
  })

  describe('onFail', () => {
    it('opens the clock screen', () => {
      const navigation = createNavigation()

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.ClockSkew)
    })

    it('opens it on a phase stack that has mounted but not navigated yet', () => {
      // React Navigation leaves a new stack's state out of the root's until something navigates in it
      const navigation = createNavigation(stack([BCSCStacks.Auth], [{ name: BCSCStacks.Auth }]))

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.ClockSkew)
    })

    it('does not open it again while it is showing', () => {
      const navigation = createNavigation(mainRoot(BCSCModals.ClockSkew))

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).not.toHaveBeenCalled()
    })

    it('does not open it on the Loading route, which registers no modals', () => {
      const navigation = createNavigation(loadingRoot())

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).not.toHaveBeenCalled()
    })

    it.each([
      [-3600, 'ahead'],
      [600, 'behind'],
    ])('logs the skew of %ss as the device clock being %s', (clockSkewSeconds, deviceClock) => {
      const utils = createUtils()
      const warnSpy = jest.spyOn(utils.logger, 'warn')

      new ServerClockSkewSystemCheck({ isClockSkewed: true, clockSkewSeconds }, createNavigation(), utils).onFail()

      expect(warnSpy).toHaveBeenCalledWith('[ServerClockSkewSystemCheck] Server clock skew detected', {
        observedSkewSeconds: Math.abs(clockSkewSeconds),
        deviceClock,
        maxAllowedSkewSeconds: 300,
      })
    })
  })

  describe('onSuccess', () => {
    it('closes the clock screen once the clock is back in sync', () => {
      const navigation = createNavigation(mainRoot(BCSCModals.ClockSkew))

      new ServerClockSkewSystemCheck(inSync, navigation, createUtils()).onSuccess()

      // Sourced from the modal, or SystemModal blocks it as an Android back button press
      expect(navigation.dispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        source: `${BCSCModals.ClockSkew}-key`,
        target: `stack-${BCSCScreens.Home}`,
      })
    })

    it('keeps it open when there is no reading', () => {
      const navigation = createNavigation(mainRoot(BCSCModals.ClockSkew))
      const clock: ClockReading = { isClockSkewed: false, clockSkewSeconds: null }

      new ServerClockSkewSystemCheck(clock, navigation, createUtils()).onSuccess()

      expect(navigation.dispatch).not.toHaveBeenCalled()
    })

    it('does not go back from another screen', () => {
      const navigation = createNavigation()

      new ServerClockSkewSystemCheck(inSync, navigation, createUtils()).onSuccess()

      expect(navigation.dispatch).not.toHaveBeenCalled()
    })
  })
})
