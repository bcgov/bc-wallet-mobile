import { ServerStatusResponseData } from '@/bcsc-theme/api/hooks/useConfigApi'
import { BCSCModals, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { MockLogger } from '@bifold/core'
import { NavigationState } from '@react-navigation/native'
import { TFunction } from 'i18next'
import { ClockReading, getClockReading, ServerClockSkewSystemCheck } from './ServerClockSkewSystemCheck'

const createUtils = () => ({
  logger: new MockLogger(),
  dispatch: jest.fn(),
  translation: jest.fn() as unknown as TFunction,
})

// The container's state is the mounted phase stack's, which registers the clock screen
const phaseStack = (...afterHome: string[]): NavigationState =>
  ({
    type: 'stack',
    key: 'stack-phase',
    stale: false,
    index: afterHome.length,
    routeNames: [BCSCScreens.Home, BCSCModals.ClockSkew],
    routes: [BCSCScreens.Home, ...afterHome].map((name) => ({ name, key: `${name}-key` })),
  }) as unknown as NavigationState

// The startup LoadingScreen is not a navigator, so there is no state
const createNavigation = (state: NavigationState | undefined = phaseStack()) => ({
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
  dispatch: jest.fn(),
  getState: jest.fn(() => state),
})

const skewed: ClockReading = { isClockSkewed: true, clockSkewSeconds: -3600 }
const inSync: ClockReading = { isClockSkewed: false, clockSkewSeconds: 120 }

const serverStatus = (serverTime: string, deviceTime: string) =>
  ({ serverTimestamp: new Date(serverTime), deviceTimestamp: new Date(deviceTime) }) as ServerStatusResponseData

describe('getClockReading', () => {
  it('reads how far the server is ahead of the device when the response arrived', () => {
    expect(getClockReading(serverStatus('2026-12-09T12:10:00Z', '2026-12-09T12:00:00Z'))).toEqual({
      isClockSkewed: true,
      clockSkewSeconds: 600,
    })
  })

  it('reads a device clock ahead of the server as negative', () => {
    expect(getClockReading(serverStatus('2026-12-09T12:00:00Z', '2026-12-09T13:00:00Z'))).toEqual({
      isClockSkewed: true,
      clockSkewSeconds: -3600,
    })
  })

  it('allows up to five minutes of skew', () => {
    expect(getClockReading(serverStatus('2026-12-09T12:04:59Z', '2026-12-09T12:00:00Z')).isClockSkewed).toBe(false)
  })

  it('has no reading without a status response', () => {
    expect(getClockReading(null)).toEqual({ isClockSkewed: false, clockSkewSeconds: null })
  })
})

describe('ServerClockSkewSystemCheck', () => {
  describe('runCheck', () => {
    it('fails when the device clock is skewed', () => {
      expect(new ServerClockSkewSystemCheck(skewed, createNavigation(), createUtils()).runCheck()).toBe(false)
    })

    it('passes when the device clock is within the allowed skew', () => {
      expect(new ServerClockSkewSystemCheck(inSync, createNavigation(), createUtils()).runCheck()).toBe(true)
    })

    it('passes when there is no reading, as nothing is known to be wrong', () => {
      const clock: ClockReading = { isClockSkewed: false, clockSkewSeconds: null }

      expect(new ServerClockSkewSystemCheck(clock, createNavigation(), createUtils()).runCheck()).toBe(true)
    })
  })

  describe('onFail', () => {
    it('opens the clock screen', () => {
      const navigation = createNavigation()

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).toHaveBeenCalledWith(BCSCModals.ClockSkew)
    })

    it('does not open it again while it is showing', () => {
      const navigation = createNavigation(phaseStack(BCSCModals.ClockSkew))

      new ServerClockSkewSystemCheck(skewed, navigation, createUtils()).onFail()

      expect(navigation.navigate).not.toHaveBeenCalled()
    })

    it('does not open it on the LoadingScreen, which registers no modals', () => {
      const navigation = { ...createNavigation(), getState: jest.fn(() => undefined) }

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
      const navigation = createNavigation(phaseStack(BCSCModals.ClockSkew))

      new ServerClockSkewSystemCheck(inSync, navigation, createUtils()).onSuccess()

      // Sourced from the modal, or SystemModal blocks it as an Android back button press
      expect(navigation.dispatch).toHaveBeenCalledWith({
        type: 'GO_BACK',
        source: `${BCSCModals.ClockSkew}-key`,
        target: 'stack-phase',
      })
    })

    it('keeps it open when there is no reading', () => {
      const navigation = createNavigation(phaseStack(BCSCModals.ClockSkew))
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
