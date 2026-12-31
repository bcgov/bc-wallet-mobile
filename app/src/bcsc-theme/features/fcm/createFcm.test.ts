// The app's FCM pair as App.tsx builds it, run against the real FcmService, FcmViewModel and PairingService.
// Firebase, notifee, the native decoder, the API client and analytics are mocked.

jest.mock('@react-native-firebase/app', () => ({ getApp: jest.fn(() => ({})) }))

jest.mock('@react-native-firebase/messaging', () => {
  const state: { backgroundHandler: any } = { backgroundHandler: undefined }
  ;(globalThis as any).__createFcmTestFirebase = state
  return {
    __esModule: true,
    getMessaging: jest.fn(() => ({})),
    getToken: jest.fn(() => Promise.resolve('token')),
    onMessage: jest.fn(() => jest.fn()),
    onNotificationOpenedApp: jest.fn(() => jest.fn()),
    // The app is opened from its icon, not by tapping the notification
    getInitialNotification: jest.fn(() => Promise.resolve(null)),
    setBackgroundMessageHandler: jest.fn((_messaging: unknown, handler: any) => {
      state.backgroundHandler = handler
    }),
  }
})

jest.mock('@notifee/react-native')

jest.mock('react-native-bcsc-core', () => ({
  decodeLoginChallenge: jest.fn(),
  isBcscNativeError: () => false,
  BcscNativeErrorCodes: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').BcscNativeErrorCodes,
}))

const mockApiClient = {
  baseURL: 'https://idsit.example',
  fetchJwk: jest.fn(async () => ({ kty: 'RSA', n: 'n', e: 'AQAB' })),
}
jest.mock('../../contexts/BCSCApiClientContext', () => ({ getBCSCApiClient: jest.fn(() => mockApiClient) }))

jest.mock('@/utils/analytics/analytics-singleton', () => ({ Analytics: { trackErrorEvent: jest.fn() } }))

import { Mode } from '@/constants'
import notifee from '@notifee/react-native'
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging'
import { AppState, Platform } from 'react-native'
import { decodeLoginChallenge } from 'react-native-bcsc-core'
import { PairingService } from '../pairing'
import { VerificationResponseService } from '../verification-response'
import { createFcm } from './createFcm'
import { FcmViewModel } from './FcmViewModel'

const firebase = (globalThis as any).__createFcmTestFirebase as {
  backgroundHandler?: (message: unknown) => Promise<unknown>
}

const LOGIN_PUSH = {
  messageId: 'm-1',
  data: { bcsc_challenge_request: 'login-jwt' },
  notification: { title: 'Login request', body: 'Log in to Test Service' },
}

const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

// What RNFB does on Android when the app isn't in the foreground: the push starts a headless JS task, which
// runs the handler set through setBackgroundMessageHandler or drops the message when none is set
const deliverToHeadlessTask = async (message: unknown) => {
  if (!firebase.backgroundHandler) {
    return
  }
  await firebase.backgroundHandler(message)
}

describe('createFcm', () => {
  let logger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock; debug: jest.Mock }
  let pairingService: PairingService

  const buildAtModuleScope = (mode = Mode.BCSC) =>
    createFcm(logger as any, pairingService, new VerificationResponseService(logger as any), mode)

  beforeEach(() => {
    jest.clearAllMocks()
    firebase.backgroundHandler = undefined
    Object.assign(AppState, { currentState: 'background' })
    jest.mocked(notifee.getDisplayedNotifications).mockResolvedValue([])
    jest.mocked(decodeLoginChallenge).mockResolvedValue({
      verified: true,
      claims: {
        bcsc_client_name: 'Test Service',
        bcsc_challenge: 'pairing-code',
        exp: Math.floor(Date.now() / 1000) + 480,
      },
    } as any)
    logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
    pairingService = new PairingService(logger as any)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('a login push while the app is not in the foreground, then the app opened from its icon', () => {
    // <App> mounting runs initialize(); the root's useProcessPendingChallenges processes once ready and active
    const openFromIcon = async (viewModel: FcmViewModel) => {
      Object.assign(AppState, { currentState: 'active' })
      viewModel.initialize()
      await flush()
      await viewModel.processPendingChallenges()
      await flush()
    }

    const loginRequest = expect.objectContaining({
      serviceTitle: 'Test Service',
      pairingCode: 'pairing-code',
      source: 'fcm',
    })

    it('hands the login request to the pairing flow when the app was in the background', async () => {
      jest.replaceProperty(Platform, 'OS', 'android')
      const { viewModel } = buildAtModuleScope()
      viewModel.initialize() // <App> mounted earlier in this process
      await flush()
      Object.assign(AppState, { currentState: 'background' })

      await deliverToHeadlessTask(LOGIN_PUSH)
      await openFromIcon(viewModel)

      expect(pairingService.getPendingPairing()).toEqual(loginRequest)
    })

    it('hands the login request to the pairing flow when Android was not running the app', async () => {
      jest.replaceProperty(Platform, 'OS', 'android')
      const { viewModel } = buildAtModuleScope()

      // The push starts the JS runtime without mounting <App>
      await deliverToHeadlessTask(LOGIN_PUSH)
      await openFromIcon(viewModel)

      expect(pairingService.getPendingPairing()).toEqual(loginRequest)
    })

    it('hands the login request left in Notification Centre to the pairing flow when iOS had force-quit the app', async () => {
      jest.replaceProperty(Platform, 'OS', 'ios')
      const { viewModel } = buildAtModuleScope()
      // iOS runs no app code for a push to a force-quit app; the notification stays delivered
      ;(notifee.getDisplayedNotifications as jest.Mock).mockResolvedValue([
        {
          id: 'n-1',
          date: String(Date.now()),
          notification: {
            id: 'n-1',
            title: 'Login request',
            body: 'Log in to Test Service',
            data: { bcsc_challenge_request: 'login-jwt' },
            remote: { messageId: 'm-1', senderId: 'sender' },
          },
        },
      ])

      await openFromIcon(viewModel)

      expect(pairingService.getPendingPairing()).toEqual(loginRequest)
    })
  })

  it('touches no Firebase API in BC Wallet mode', () => {
    buildAtModuleScope(Mode.BCWallet)

    expect(getMessaging).not.toHaveBeenCalled()
    expect(setBackgroundMessageHandler).not.toHaveBeenCalled()
  })
})
