import { Mode } from '@/constants'
import { AppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import notifee, { AndroidImportance } from '@notifee/react-native'
import { AppState, AppStateStatus, DeviceEventEmitter, Platform } from 'react-native'
import { decodeLoginChallenge } from 'react-native-bcsc-core'
import { BCSCEventTypes } from '../../../events/eventTypes'
import { getBCSCApiClient } from '../../contexts/BCSCApiClientContext'
import { BCSCEvent, BCSCReason } from '../../utils/id-token'
import { PairingService } from '../pairing'
import { VerificationResponseService } from '../verification-response'
import { FcmViewModel } from './FcmViewModel'
import { FcmDeliveryContext, FcmDeliverySource, FcmMessage, FcmMessageType, FcmService } from './services/fcm-service'

jest.mock('@notifee/react-native')

jest.mock('@/utils/analytics/analytics-singleton', () => ({
  Analytics: {
    trackErrorEvent: jest.fn(),
  },
}))

// Mock dependencies
jest.mock('react-native-bcsc-core', () => ({
  decodeLoginChallenge: jest.fn(),
  isBcscNativeError: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').isBcscNativeError,
  BcscNativeErrorCodes: jest.requireActual('../../../../__mocks__/react-native-bcsc-core').BcscNativeErrorCodes,
}))

// Mock the API client getter
const mockGetTokensForRefreshToken = jest.fn()
const mockFetchJwk = jest.fn()
const mockApiClient = {
  baseURL: 'https://test.example.com',
  fetchJwk: mockFetchJwk,
  getTokensForRefreshToken: mockGetTokensForRefreshToken,
  tokens: {
    refresh_token: 'mock-refresh-token',
  },
}

jest.mock('../../contexts/BCSCApiClientContext', () => ({
  getBCSCApiClient: jest.fn(() => mockApiClient),
}))

describe('FcmViewModel', () => {
  let viewModel: FcmViewModel
  let mockFcmService: jest.Mocked<FcmService>
  let mockLogger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock; debug: jest.Mock }
  let mockPairingService: jest.Mocked<PairingService>
  let mockVerificationResponseService: jest.Mocked<VerificationResponseService>
  let capturedMessageHandler: ((message: FcmMessage, delivery?: FcmDeliveryContext) => void) | null = null

  beforeEach(() => {
    jest.clearAllMocks()
    capturedMessageHandler = null

    // Reset mockApiClient to default state
    mockApiClient.baseURL = 'https://test.example.com'
    mockApiClient.tokens = { refresh_token: 'mock-refresh-token' }

    // Reset getBCSCApiClient to return mockApiClient (in case a test changed it)
    const mockGetBCSCApiClient = getBCSCApiClient as jest.Mock
    mockGetBCSCApiClient.mockReturnValue(mockApiClient)

    mockFcmService = {
      init: jest.fn(),
      destroy: jest.fn(),
      subscribe: jest.fn((handler) => {
        capturedMessageHandler = handler
        return jest.fn()
      }),
      registerBackgroundHandler: jest.fn(),
      readDeliveredNotifications: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<FcmService>

    mockLogger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    }

    mockPairingService = {
      handlePairing: jest.fn(),
    } as unknown as jest.Mocked<PairingService>

    mockVerificationResponseService = {
      handleRequestReviewed: jest.fn(),
    } as unknown as jest.Mocked<VerificationResponseService>

    // Mock fetchJwk to return a test JWK
    mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })

    viewModel = new FcmViewModel(
      mockFcmService,
      mockLogger as any,
      mockPairingService,
      mockVerificationResponseService,
      Mode.BCSC
    )
  })

  describe('initialize', () => {
    it('subscribes to FCM service and calls init', () => {
      viewModel.initialize()

      expect(mockFcmService.subscribe).toHaveBeenCalledTimes(1)
      expect(mockFcmService.init).toHaveBeenCalledTimes(1)
    })

    it('re-reads the launch notification without subscribing again when initialized twice', () => {
      viewModel.initialize()
      viewModel.initialize()

      expect(mockFcmService.subscribe).toHaveBeenCalledTimes(1)
      expect(mockFcmService.init).toHaveBeenCalledTimes(2)
    })

    it('does not touch the FCM service in BCWallet mode when initialized twice', () => {
      const bcWalletViewModel = new FcmViewModel(
        mockFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCWallet
      )

      bcWalletViewModel.initialize()
      bcWalletViewModel.initialize()

      expect(mockFcmService.subscribe).not.toHaveBeenCalled()
      expect(mockFcmService.init).not.toHaveBeenCalled()
    })

    it('does not subscribe again after the background capture has', () => {
      viewModel.registerBackgroundCapture()
      viewModel.initialize()

      expect(mockFcmService.subscribe).toHaveBeenCalledTimes(1)
      expect(mockFcmService.init).toHaveBeenCalledTimes(1)
    })

    it('subscribes before calling init to avoid missing messages', () => {
      const callOrder: string[] = []
      mockFcmService.subscribe.mockImplementation((handler) => {
        callOrder.push('subscribe')
        capturedMessageHandler = handler
        return jest.fn()
      })
      mockFcmService.init.mockImplementation(() => {
        callOrder.push('init')
        return Promise.resolve()
      })

      viewModel.initialize()

      expect(callOrder).toEqual(['subscribe', 'init'])
    })

    it('logs an error when the FCM service fails to initialize', async () => {
      const error = new Error('init failed')
      mockFcmService.init.mockRejectedValueOnce(error)

      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockLogger.error).toHaveBeenCalledWith('[FcmViewModel] Failed to initialize FCM service', error)
    })

    it('logs an error when re-reading the launch notification fails', async () => {
      viewModel.initialize()

      const error = new Error('read failed')
      mockFcmService.init.mockRejectedValueOnce(error)

      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockLogger.error).toHaveBeenCalledWith('[FcmViewModel] Failed to initialize FCM service', error)
    })

    describe('registerBackgroundCapture', () => {
      it('subscribes and registers the background handler without initializing', () => {
        viewModel.registerBackgroundCapture()

        expect(mockFcmService.subscribe).toHaveBeenCalledTimes(1)
        expect(mockFcmService.registerBackgroundHandler).toHaveBeenCalledTimes(1)
        expect(mockFcmService.init).not.toHaveBeenCalled()
      })

      it('captures a background challenge delivered before initialize', async () => {
        viewModel.registerBackgroundCapture()

        await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'early-jwt' } } as FcmMessage, {
          source: FcmDeliverySource.Background,
        })

        expect(mockLogger.info).toHaveBeenCalledWith(
          '[FcmViewModel] Captured a login challenge received in the background'
        )
      })

      it('does not touch the FCM service in BCWallet mode', () => {
        const bcWalletViewModel = new FcmViewModel(
          mockFcmService,
          mockLogger as any,
          mockPairingService,
          mockVerificationResponseService,
          Mode.BCWallet
        )

        bcWalletViewModel.registerBackgroundCapture()

        expect(mockFcmService.subscribe).not.toHaveBeenCalled()
        expect(mockFcmService.registerBackgroundHandler).not.toHaveBeenCalled()
      })

      it('logs a failed registration instead of throwing', () => {
        const error = new Error('Firebase not ready')
        mockFcmService.registerBackgroundHandler.mockImplementation(() => {
          throw error
        })

        expect(() => viewModel.registerBackgroundCapture()).not.toThrow()
        expect(mockLogger.error).toHaveBeenCalledWith('[FcmViewModel] Failed to register the background capture', error)
      })
    })

    it('fetches server JWK on initialization when API client is available', async () => {
      viewModel.initialize()

      // Wait for async fetch
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockFetchJwk).toHaveBeenCalled()
    })
  })

  describe('handleMessage routing', () => {
    beforeEach(async () => {
      viewModel.initialize()
      // Wait for async JWK fetch to complete
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    it('routes challenge messages to handleChallengeRequest', async () => {
      const mockResult = {
        verified: true,
        claims: {
          bcsc_client_name: 'Test Service',
          bcsc_challenge: 'challenge123',
        },
      }
      const mockDecode = decodeLoginChallenge as jest.Mock
      mockDecode.mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'test-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(decodeLoginChallenge).toHaveBeenCalledWith('test-jwt', { kty: 'RSA', n: 'test', e: 'AQAB' })
    })

    it('routes status messages to handleStatusNotification', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: { bcsc_status_notification: 'approved', title: 'Status Update', message: 'Approved!' },
        rawMessage: { data: {}, notification: undefined },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Status notification received'))
      expect(notifee.displayNotification).not.toHaveBeenCalled()
    })

    // Tray taps and cold starts arrive with no delivery context: the OS has already shown the notification.
    it('does not re-show a status notification opened from the tray (no delivery context)', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: 'approved',
          title: 'App Setup Complete',
          message: 'Identity verified and the app is ready to use.',
        },
        rawMessage: {
          data: {},
          notification: { title: 'App Setup Complete', body: 'Identity verified and the app is ready to use.' },
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Status notification received'))
      expect(notifee.displayNotification).not.toHaveBeenCalled()
    })

    it('routes notification messages to handleGenericNotification', async () => {
      const message = {
        type: FcmMessageType.Notification,
        data: { title: 'Test Title', body: 'Test Body' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Handling generic notification'))
    })

    it('logs warning for unknown message types', async () => {
      const message = {
        type: FcmMessageType.Unknown,
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown message type'))
    })
  })

  describe('handleChallengeRequest', () => {
    beforeEach(() => {
      viewModel.initialize()
    })

    it('decodes JWT and calls pairing service with correct payload', async () => {
      const mockResult = {
        verified: true,
        claims: {
          bcsc_client_name: 'My Service',
          bcsc_challenge: 'code456',
        },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'valid-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockPairingService.handlePairing).toHaveBeenCalledWith({
        serviceTitle: 'My Service',
        pairingCode: 'code456',
        source: 'fcm',
      })
    })

    it('logs error when required claims are missing', async () => {
      const mockResult = {
        verified: true,
        claims: {
          bcsc_client_name: '',
          bcsc_challenge: '',
        },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'jwt-with-missing-claims' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('missing required fields'))
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it('logs error with ERR_114 event code when decodeLoginChallenge throws', async () => {
      const mockDecode = decodeLoginChallenge as jest.Mock
      mockDecode.mockRejectedValue(new Error('Invalid JWT'))

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'invalid-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('err_114_failed_to_get_claims_set_after_decrypt_and_verify'),
        expect.objectContaining({ appEvent: 'err_114_failed_to_get_claims_set_after_decrypt_and_verify' })
      )
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it('emits ERR_111 when verified is false and server JWK is unavailable', async () => {
      // Create a fresh viewModel where JWK fetch returns null
      mockFetchJwk.mockResolvedValue(null)
      // eslint-disable-next-line prefer-const
      let localHandler: ((message: FcmMessage) => void) | undefined
      const localFcmService = {
        init: jest.fn(),
        destroy: jest.fn(),
        subscribe: jest.fn((h: (message: FcmMessage) => void) => {
          localHandler = h
          return jest.fn()
        }),
      } as unknown as jest.Mocked<FcmService>

      const noJwkViewModel = new FcmViewModel(
        localFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCSC
      )

      const mockErrorHandler = jest.fn()
      noJwkViewModel.setErrorHandler(mockErrorHandler)
      noJwkViewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      const mockResult = {
        verified: false,
        claims: {
          bcsc_client_name: 'My Service',
          bcsc_challenge: 'code456',
        },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'unverified-jwt' },
      } as FcmMessage

      await localHandler?.(message)

      expect(mockErrorHandler).toHaveBeenCalledTimes(1)
      const error = mockErrorHandler.mock.calls[0][0]
      expect(error).toBeInstanceOf(AppError)
      expect(error.appEvent).toBe(AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK)
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('JWK unavailable'))
    })

    it('calls error handler and does not process pairing when verified is false', async () => {
      const mockErrorHandler = jest.fn()
      viewModel.setErrorHandler(mockErrorHandler)

      const mockResult = {
        verified: false,
        claims: {
          bcsc_client_name: 'My Service',
          bcsc_challenge: 'code456',
        },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'unverified-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockErrorHandler).toHaveBeenCalledTimes(1)
      const error = mockErrorHandler.mock.calls[0][0]
      expect(error).toBeInstanceOf(AppError)
      expect(error.appEvent).toBe(AppEventCode.ERR_112_JWS_VERIFICATION_FAILED)
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('JWS verification failed'))
    })

    it('processes pairing normally when verified is true', async () => {
      const mockErrorHandler = jest.fn()
      viewModel.setErrorHandler(mockErrorHandler)

      const mockResult = {
        verified: true,
        claims: {
          bcsc_client_name: 'My Service',
          bcsc_challenge: 'code456',
        },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'verified-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockErrorHandler).not.toHaveBeenCalled()
      expect(mockPairingService.handlePairing).toHaveBeenCalledWith({
        serviceTitle: 'My Service',
        pairingCode: 'code456',
        source: 'fcm',
      })
    })

    it('drops the challenge and surfaces an error when the card is expired', async () => {
      const mockErrorHandler = jest.fn()
      viewModel.setErrorHandler(mockErrorHandler)
      viewModel.setCardExpired(true)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'valid-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockErrorHandler).toHaveBeenCalledTimes(1)
      const error = mockErrorHandler.mock.calls[0][0]
      expect(error).toBeInstanceOf(AppError)
      expect(error.appEvent).toBe(AppEventCode.CARD_STATUS_EXPIRED)
      expect(decodeLoginChallenge).not.toHaveBeenCalled()
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Card is expired, dropping challenge'))
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Card is expired, cannot process login challenge')
      )
    })

    it('wraps decodeLoginChallenge errors as AppError with claims set fallback', async () => {
      const nativeError = Object.assign(new Error('Invalid JWS format'), { code: 'E_FAILED_TO_PARSE_JWS' })
      ;(decodeLoginChallenge as jest.Mock).mockRejectedValue(nativeError)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'malformed-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.stringContaining('err_114_failed_to_get_claims_set_after_decrypt_and_verify'),
        expect.anything()
      )
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it.each([
      ['E_INVALID_JWK', AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK],
      ['E_JWS_VERIFY_ERROR', AppEventCode.ERR_113_UNABLE_TO_VERIFY_JOSE_EXCEPTION],
    ])('surfaces a %s rejection to the error handler with its own code', async (code, appEvent) => {
      const mockErrorHandler = jest.fn()
      viewModel.setErrorHandler(mockErrorHandler)
      const nativeError = Object.assign(new Error('verifier failure'), { code })
      ;(decodeLoginChallenge as jest.Mock).mockRejectedValue(nativeError)

      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'challenge-jwt' } } as FcmMessage)

      expect(mockErrorHandler).toHaveBeenCalledTimes(1)
      const error = mockErrorHandler.mock.calls[0][0]
      expect(error).toBeInstanceOf(AppError)
      expect(error.appEvent).toBe(appEvent)
      expect(error.cause).toBe(nativeError)
      expect(error.handled).toBe(true)
      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining(appEvent), error)
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it('surfaces any other decode failure to the error handler as ERR_114', async () => {
      const mockErrorHandler = jest.fn()
      viewModel.setErrorHandler(mockErrorHandler)
      ;(decodeLoginChallenge as jest.Mock).mockRejectedValue(new Error('Invalid JWT'))

      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'invalid-jwt' } } as FcmMessage)

      expect(mockErrorHandler).toHaveBeenCalledTimes(1)
      expect(mockErrorHandler.mock.calls[0][0].appEvent).toBe(
        AppEventCode.ERR_114_FAILED_TO_GET_CLAIMS_SET_AFTER_DECRYPT_AND_VERIFY
      )
    })
  })

  describe('handleGenericNotification', () => {
    beforeEach(() => {
      viewModel.initialize()
    })

    // Notifications without a `bcsc_*` data key belong to the mediator, not IAS - the OS presents them
    // while backgrounded and we never re-present them in the foreground.
    it('never displays a foreground notification', async () => {
      const message = {
        type: FcmMessageType.Notification,
        data: { title: 'Hello', body: 'World' },
      } as FcmMessage

      await capturedMessageHandler?.(message, { source: FcmDeliverySource.Foreground })

      expect(notifee.displayNotification).not.toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('Notification not owned by BCSC'))
    })
  })

  describe('foreground display of status notifications', () => {
    const message = {
      type: FcmMessageType.Status,
      data: { bcsc_status_notification: 'approved', title: 'Status Update', message: 'Approved!' },
      rawMessage: { data: {}, notification: undefined },
    } as FcmMessage

    beforeEach(() => {
      viewModel.initialize()
    })

    afterEach(() => {
      Platform.OS = 'ios'
    })

    it('displays via notifee on iOS, which is unaffected by the empty foreground presentation options', async () => {
      Platform.OS = 'ios'

      await capturedMessageHandler?.(message, { source: FcmDeliverySource.Foreground })

      expect(notifee.createChannel).not.toHaveBeenCalled()
      expect(notifee.displayNotification).toHaveBeenCalledWith({
        title: 'Status Update',
        body: 'Approved!',
        ios: { sound: 'default', foregroundPresentationOptions: { banner: true, list: true, sound: true } },
        android: expect.any(Object),
      })
    })

    it('displays via notifee on Android with the existing channel, icon and sound', async () => {
      Platform.OS = 'android'

      await capturedMessageHandler?.(message, { source: FcmDeliverySource.Foreground })

      expect(notifee.createChannel).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'bcsc_foreground_notifications',
          importance: AndroidImportance.HIGH,
          sound: 'default',
          vibration: false,
          lights: false,
        })
      )
      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Status Update',
          body: 'Approved!',
          android: expect.objectContaining({
            channelId: 'bcsc_foreground_notifications',
            smallIcon: 'ic_notification',
            importance: AndroidImportance.HIGH,
            showTimestamp: true,
            pressAction: { id: 'default' },
          }),
        })
      )
      // A notification posted to a channel that doesn't exist yet is dropped on Android 8+.
      expect((notifee.createChannel as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
        (notifee.displayNotification as jest.Mock).mock.invocationCallOrder[0]
      )
    })

    it('leaves background delivery to the OS', async () => {
      await capturedMessageHandler?.(message, { source: FcmDeliverySource.Background })

      expect(notifee.createChannel).not.toHaveBeenCalled()
      expect(notifee.displayNotification).not.toHaveBeenCalled()
    })

    it('logs an error when the display fails', async () => {
      const mockDisplayNotification = notifee.displayNotification as jest.Mock
      mockDisplayNotification.mockRejectedValueOnce(new Error('Notification failed'))

      await capturedMessageHandler?.(message, { source: FcmDeliverySource.Foreground })

      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to show local notification'))
    })

    it.each(['createChannel', 'displayNotification'] as const)(
      'logs and still refreshes tokens when Android %s fails',
      async (method) => {
        Platform.OS = 'android'
        mockGetTokensForRefreshToken.mockResolvedValue({})
        ;(notifee[method] as jest.Mock).mockRejectedValueOnce(new Error('Notification failed'))

        await capturedMessageHandler?.(message, { source: FcmDeliverySource.Foreground })

        expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to show local notification'))
        expect(mockGetTokensForRefreshToken).toHaveBeenCalled()
      }
    )
  })

  describe('fetchServerJwk', () => {
    it('logs warning when no keys in response', async () => {
      mockFetchJwk.mockResolvedValue(null)

      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('No keys found in JWKS response'))
    })

    it('logs error when fetch fails', async () => {
      mockFetchJwk.mockRejectedValue(new Error('Network error'))

      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockLogger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch server JWK'))
    })

    it('logs warning when API client is not available', async () => {
      const mockGetBCSCApiClient = getBCSCApiClient as jest.Mock
      mockGetBCSCApiClient.mockReturnValue(null)

      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('API client not available'))
    })

    it('refetches JWK when environment changes', async () => {
      // First initialization with original baseURL
      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockFetchJwk).toHaveBeenCalledTimes(1)

      // Simulate environment change
      mockApiClient.baseURL = 'https://new-environment.com'
      mockFetchJwk.mockClear()

      // Process a challenge - should detect environment change and refetch
      const mockResult = {
        verified: true,
        claims: {
          bcsc_client_name: 'Test Service',
          bcsc_challenge: 'challenge123',
        },
      }
      const mockDecode = decodeLoginChallenge as jest.Mock
      mockDecode.mockResolvedValue(mockResult)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'test-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockFetchJwk).toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('environment changed'))
    })
  })

  describe('status notification (non-request-reviewed)', () => {
    let emitSpy: jest.SpyInstance

    beforeEach(() => {
      viewModel.initialize()
      emitSpy = jest.spyOn(DeviceEventEmitter, 'emit')
    })

    afterEach(() => {
      emitSpy.mockRestore()
    })

    it('does not call VerificationResponseService for non-Authorization events', async () => {
      const statusClaims = {
        bcsc_event: BCSCEvent.Renewal,
        bcsc_reason: BCSCReason.Renew,
        aud: 'test',
        iss: 'test',
        exp: 12345,
        iat: 12345,
        jti: 'test-jti',
      }

      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: JSON.stringify(statusClaims),
          title: 'Renewal',
          message: 'Your account has been renewed',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
    })

    it('does not call VerificationResponseService for Authorization with non-approval reason', async () => {
      const statusClaims = {
        bcsc_event: BCSCEvent.Authorization,
        bcsc_reason: BCSCReason.CanceledByAgent,
        aud: 'test',
        iss: 'test',
        exp: 12345,
        iat: 12345,
        jti: 'test-jti',
      }

      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: JSON.stringify(statusClaims),
          title: 'Status Update',
          message: 'Your account status has changed',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
    })

    it('handles missing bcsc_status_notification gracefully', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: '',
          title: 'Status Update',
          message: 'Some message',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      // With empty notification, parseStatusNotificationClaims returns null silently
      // and no verification response is triggered
      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
    })

    it('handles JSON parse failure gracefully', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: 'invalid-json{',
          title: 'Status Update',
          message: 'Some message',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      // With invalid JSON, parseStatusNotificationClaims returns null silently
      // and no verification response is triggered
      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
    })
  })

  describe('verification request reviewed detection (send-video)', () => {
    let emitSpy: jest.SpyInstance

    beforeEach(() => {
      viewModel.initialize()
      emitSpy = jest.spyOn(DeviceEventEmitter, 'emit')
      mockGetTokensForRefreshToken.mockResolvedValue({})
    })

    afterEach(() => {
      emitSpy.mockRestore()
    })

    it('calls handleRequestReviewed when title is "Verification Request Reviewed"', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: '',
          title: 'Verification Request Reviewed',
          message: 'Your verification request has been reviewed.',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockVerificationResponseService.handleRequestReviewed).toHaveBeenCalled()
    })

    it('does not refresh tokens when verification request reviewed is detected', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: '',
          title: 'Verification Request Reviewed',
          message: 'Your verification request has been reviewed.',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockVerificationResponseService.handleRequestReviewed).toHaveBeenCalled()
      expect(emitSpy).not.toHaveBeenCalledWith(BCSCEventTypes.TOKENS_REFRESHED)
    })

    it('does not call handleRequestReviewed for other titles', async () => {
      const message = {
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: '',
          title: 'Some Other Title',
          message: 'Some message',
        },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
    })
  })

  describe('processPendingChallenges', () => {
    const mockGetBCSCApiClient = getBCSCApiClient as jest.Mock

    beforeEach(() => {
      viewModel.initialize()
    })

    it('buffers challenge when API client is not ready', async () => {
      mockGetBCSCApiClient.mockReturnValue(null)

      const message = {
        type: FcmMessageType.Challenge,
        data: { jwt: 'test-jwt' },
      } as FcmMessage

      await capturedMessageHandler?.(message)

      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(expect.stringContaining('API client not ready'))
    })

    it('processes buffered challenge once API client is ready', async () => {
      mockGetBCSCApiClient.mockReturnValue(null)

      const mockResult = {
        verified: true,
        claims: { bcsc_client_name: 'Test Service', bcsc_challenge: 'challenge123' },
      }
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue(mockResult)

      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'test-jwt' } } as FcmMessage)
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()

      mockGetBCSCApiClient.mockReturnValue(mockApiClient)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledWith({
        serviceTitle: 'Test Service',
        pairingCode: 'challenge123',
        source: 'fcm',
      })
    })

    it('processes multiple buffered challenges', async () => {
      mockGetBCSCApiClient.mockReturnValue(null)
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue({
        verified: true,
        claims: { bcsc_client_name: 'Test Service', bcsc_challenge: 'code' },
      })

      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'jwt-1' } } as FcmMessage)
      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'jwt-2' } } as FcmMessage)

      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()

      mockGetBCSCApiClient.mockReturnValue(mockApiClient)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(2)
    })

    it('does nothing when queue is empty', async () => {
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(decodeLoginChallenge).not.toHaveBeenCalled()
      expect(mockLogger.info).not.toHaveBeenCalledWith(expect.stringContaining('pending challenge(s)'))
    })

    it('clears the queue so a second call does not reprocess', async () => {
      mockGetBCSCApiClient.mockReturnValue(null)
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue({
        verified: true,
        claims: { bcsc_client_name: 'Test Service', bcsc_challenge: 'code' },
      })

      await capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'test-jwt' } } as FcmMessage)

      mockGetBCSCApiClient.mockReturnValue(mockApiClient)
      await viewModel.processPendingChallenges()
      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)

      mockPairingService.handlePairing.mockClear()
      await viewModel.processPendingChallenges()
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it('hands off a login request taken from Notification Centre, with its expiry', async () => {
      const exp = Math.floor(Date.now() / 1000) + 480
      ;(decodeLoginChallenge as jest.Mock).mockResolvedValue({
        verified: true,
        claims: { bcsc_client_name: 'Test Service', bcsc_challenge: 'code', exp },
      })
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.({ type: FcmMessageType.Challenge, data: { jwt: 'delivered-jwt' } } as FcmMessage, {
          source: FcmDeliverySource.Background,
        })
      })

      await viewModel.processPendingChallenges()
      // While the app is active the capture drains on its own, so the hand-off can land after the call resolves
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockPairingService.handlePairing).toHaveBeenCalledWith({
        serviceTitle: 'Test Service',
        pairingCode: 'code',
        source: 'fcm',
        expiresAt: exp * 1000,
      })
    })

    it('does not read Notification Centre in BCWallet mode', async () => {
      const bcWalletViewModel = new FcmViewModel(
        mockFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCWallet
      )

      await bcWalletViewModel.processPendingChallenges()

      expect(mockFcmService.readDeliveredNotifications).not.toHaveBeenCalled()
    })
  })

  describe('background challenges', () => {
    const mockGetBCSCApiClient = getBCSCApiClient as jest.Mock
    const mockDecode = decodeLoginChallenge as jest.Mock
    const EXP_SECONDS = Math.floor(Date.now() / 1000) + 3600
    const originalAppState = AppState.currentState
    const setAppState = (state: AppStateStatus) => {
      Object.assign(AppState, { currentState: state })
    }

    const challenge = (jwt: string) => ({ type: FcmMessageType.Challenge, data: { jwt } }) as FcmMessage
    const background = { source: FcmDeliverySource.Background } as const
    const verified = (code = 'code') => ({
      verified: true,
      claims: { bcsc_client_name: 'Service', bcsc_challenge: code, exp: EXP_SECONDS },
    })

    beforeEach(() => {
      viewModel.initialize()
      setAppState('background')
      mockDecode.mockResolvedValue(verified())
    })

    afterEach(() => {
      setAppState(originalAppState)
    })

    const flushMicrotasks = async () => {
      for (let i = 0; i < 5; i++) {
        await Promise.resolve()
      }
    }

    // The outer view model has already cached a key, so these tests start over with the fetch failing
    const initializeWithoutKey = async () => {
      mockFetchJwk.mockResolvedValue(null)
      viewModel = new FcmViewModel(
        mockFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCSC
      )
      const onError = jest.fn()
      viewModel.setErrorHandler(onError)
      viewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))
      return onError
    }

    it('captures a challenge without decoding, fetching a key, pairing or alerting', async () => {
      const onError = jest.fn()
      viewModel.setErrorHandler(onError)
      mockFetchJwk.mockClear()

      await capturedMessageHandler?.(challenge('jwt-1'), background)

      expect(mockDecode).not.toHaveBeenCalled()
      expect(mockFetchJwk).not.toHaveBeenCalled()
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
    })

    it('logs the capture without the payload', async () => {
      await capturedMessageHandler?.(challenge('secret-jwt'), background)

      const logged = mockLogger.info.mock.calls.map(([line]) => line).join('\n')
      expect(logged).toContain('Captured a login challenge')
      expect(logged).not.toContain('secret-jwt')
    })

    it('does no token refresh, review handling or display for a background status message', async () => {
      const status = {
        type: FcmMessageType.Status,
        data: { bcsc_status_notification: '{}', title: 'Title', message: 'Message' },
      } as FcmMessage

      await capturedMessageHandler?.(status, background)

      expect(mockGetTokensForRefreshToken).not.toHaveBeenCalled()
      expect(mockVerificationResponseService.handleRequestReviewed).not.toHaveBeenCalled()
      expect(notifee.displayNotification).not.toHaveBeenCalled()
    })

    it('ignores a background generic notification', async () => {
      const notification = { type: FcmMessageType.Notification, data: { title: 'T', body: 'B' } } as FcmMessage

      await capturedMessageHandler?.(notification, background)

      expect(notifee.displayNotification).not.toHaveBeenCalled()
      expect(mockLogger.info).not.toHaveBeenCalledWith(expect.stringContaining('Notification not owned by BCSC'))
    })

    it('hands a captured challenge off with its expiry when processed', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledWith({
        serviceTitle: 'Service',
        pairingCode: 'code',
        source: 'fcm',
        expiresAt: EXP_SECONDS * 1000,
      })
    })

    it('hands a captured challenge off without an expiry when the challenge has no exp', async () => {
      mockDecode.mockResolvedValue({ ...verified(), claims: { ...verified().claims, exp: 0 } })

      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing.mock.calls[0][0].expiresAt).toBeUndefined()
    })

    it('hands a tapped challenge off without an expiry', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'))

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing.mock.calls[0][0].expiresAt).toBeUndefined()
    })

    it('hands off only the newer of two background challenges', async () => {
      mockDecode.mockImplementation(async (jwt: string) => verified(jwt))

      await capturedMessageHandler?.(challenge('older'), background)
      await capturedMessageHandler?.(challenge('newer'), background)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing).toHaveBeenCalledWith(expect.objectContaining({ pairingCode: 'newer' }))
    })

    it('captures the same challenge once', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('hands off once when the notification is tapped during a flush of the same challenge', async () => {
      let releaseDecode: () => void = () => undefined
      mockDecode.mockImplementation(() => new Promise((resolve) => (releaseDecode = () => resolve(verified()))))

      await capturedMessageHandler?.(challenge('jwt-1'), background)
      const flush = viewModel.processPendingChallenges()
      await Promise.resolve()
      await Promise.resolve()
      const tap = capturedMessageHandler?.(challenge('jwt-1'))
      releaseDecode()
      await Promise.all([flush, tap])

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('hands off once when a background capture lands during a tap of the same challenge', async () => {
      let releaseDecode: () => void = () => undefined
      mockDecode.mockImplementation(() => new Promise((resolve) => (releaseDecode = () => resolve(verified()))))

      const tap = capturedMessageHandler?.(challenge('jwt-1'))
      await Promise.resolve()
      await Promise.resolve()
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      releaseDecode()
      await tap
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('hands off once when Notification Centre still holds a challenge a tap is handling', async () => {
      setAppState('active')
      // Every decode is released, so a second hand-off shows up as a count rather than a hang
      const releaseDecodes: Array<() => void> = []
      mockDecode.mockImplementation(() => new Promise((resolve) => releaseDecodes.push(() => resolve(verified()))))
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.(challenge('jwt-1'), background)
      })

      const tap = capturedMessageHandler?.(challenge('jwt-1'))
      await Promise.resolve()
      await Promise.resolve()
      await viewModel.processPendingChallenges()
      releaseDecodes.forEach((release) => release())
      await tap
      await flushMicrotasks()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not hand off again a challenge Notification Centre still holds after a tap handed it off', async () => {
      setAppState('active')
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.(challenge('jwt-1'), background)
      })

      await capturedMessageHandler?.(challenge('jwt-1'))
      await viewModel.processPendingChallenges()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not hand off again a tapped challenge a Notification Centre read already handed off', async () => {
      setAppState('active')
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.(challenge('jwt-1'), background)
      })

      await viewModel.processPendingChallenges()
      await new Promise((resolve) => setTimeout(resolve, 0))
      await capturedMessageHandler?.(challenge('jwt-1'))

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not hand off again a challenge a second read finds after the first read handed it off', async () => {
      setAppState('active')
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.(challenge('jwt-1'), background)
      })

      await viewModel.processPendingChallenges()
      await new Promise((resolve) => setTimeout(resolve, 0))
      await viewModel.processPendingChallenges()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not let a handed-off challenge found again displace a newer capture', async () => {
      mockDecode.mockImplementation(async (jwt: string) => verified(jwt))
      await capturedMessageHandler?.(challenge('older'))
      await capturedMessageHandler?.(challenge('newer'), background)
      mockFcmService.readDeliveredNotifications.mockImplementation(async () => {
        capturedMessageHandler?.(challenge('older'), background)
      })

      await viewModel.processPendingChallenges()

      const handedOff = mockPairingService.handlePairing.mock.calls.map(([payload]) => payload.pairingCode)
      expect(handedOff).toEqual(['older', 'newer'])
    })

    it('stops remembering a handed-off challenge once it has expired', async () => {
      const expiredExp = Math.floor(Date.now() / 1000) - 3600
      mockDecode.mockImplementation(async (jwt: string) =>
        jwt === 'expired' ? { ...verified(jwt), claims: { ...verified(jwt).claims, exp: expiredExp } } : verified(jwt)
      )

      await capturedMessageHandler?.(challenge('expired'))
      await capturedMessageHandler?.(challenge('jwt-2'))
      await capturedMessageHandler?.(challenge('expired'), background)
      await viewModel.processPendingChallenges()

      // Handed to the expiry check, which drops it, rather than skipped as already handed off
      expect(mockPairingService.handlePairing).toHaveBeenLastCalledWith(
        expect.objectContaining({ pairingCode: 'expired', expiresAt: expiredExp * 1000 })
      )
    })

    it('lets a tap supersede a queued capture of the same challenge', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await capturedMessageHandler?.(challenge('jwt-1'))
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing.mock.calls[0][0].expiresAt).toBeUndefined()
    })

    it('drains at once when the capture lands while the app is active', async () => {
      setAppState('active')

      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not drain at once while the app is in the background', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
    })

    it('keeps a captured challenge, without an alert, while no server key is available', async () => {
      const onError = await initializeWithoutKey()
      mockDecode.mockResolvedValue({ ...verified(), verified: false })

      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await viewModel.processPendingChallenges()

      expect(onError).not.toHaveBeenCalled()
      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()

      mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })
      mockDecode.mockResolvedValue(verified())
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
    })

    it('does not put an older retry back once a newer capture is waiting', async () => {
      await initializeWithoutKey()
      let releaseOlder: () => void = () => undefined
      let olderAttempts = 0
      // The first attempt for "older" is held open and fails for want of a key; a put-back would retry it
      // with the key available, where it verifies
      mockDecode.mockImplementation((jwt: string) =>
        jwt === 'older' && olderAttempts++ === 0
          ? new Promise((resolve) => (releaseOlder = () => resolve({ ...verified(jwt), verified: false })))
          : Promise.resolve(verified(jwt))
      )

      await capturedMessageHandler?.(challenge('older'), background)
      const retry = viewModel.processPendingChallenges()
      await flushMicrotasks()
      await capturedMessageHandler?.(challenge('newer'), background)
      releaseOlder()
      await retry

      mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing).toHaveBeenCalledWith(expect.objectContaining({ pairingCode: 'newer' }))
    })

    it('keeps a newer capture when an older background challenge is handed off', async () => {
      let releaseOlder: () => void = () => undefined
      mockDecode.mockImplementation((jwt: string) =>
        jwt === 'older'
          ? new Promise((resolve) => (releaseOlder = () => resolve(verified(jwt))))
          : Promise.resolve(verified(jwt))
      )

      await capturedMessageHandler?.(challenge('older'), background)
      const flush = viewModel.processPendingChallenges()
      await flushMicrotasks()
      await capturedMessageHandler?.(challenge('newer'), background)
      releaseOlder()
      await flush
      await viewModel.processPendingChallenges()

      const handedOff = mockPairingService.handlePairing.mock.calls.map(([payload]) => payload.pairingCode)
      expect(handedOff).toEqual(['older', 'newer'])
    })

    it('hands off once a challenge already queued from a tap is then captured in the background', async () => {
      mockGetBCSCApiClient.mockReturnValue(null)
      await capturedMessageHandler?.(challenge('jwt-1'))
      await capturedMessageHandler?.(challenge('jwt-1'), background)

      mockGetBCSCApiClient.mockReturnValue(mockApiClient)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      expect(mockPairingService.handlePairing.mock.calls[0][0].expiresAt).toBeUndefined()
    })

    describe('a tap that arrives while the capture is being processed', () => {
      const startFlushThenTap = async (releaseWith: object) => {
        let release: () => void = () => undefined
        mockDecode.mockImplementation(() => new Promise((resolve) => (release = () => resolve(releaseWith))))
        await capturedMessageHandler?.(challenge('jwt-1'), background)
        const flush = viewModel.processPendingChallenges()
        await flushMicrotasks()
        const tap = capturedMessageHandler?.(challenge('jwt-1'))
        release()
        await Promise.all([flush, tap])
      }

      it('alerts for a missing key, as a tap does, and does not retry', async () => {
        const onError = await initializeWithoutKey()

        await startFlushThenTap({ ...verified(), verified: false })
        mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })
        mockDecode.mockResolvedValue(verified())
        await viewModel.processPendingChallenges()

        expect(onError).toHaveBeenCalledTimes(1)
        expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      })

      it('leaves a later background redelivery of the same challenge with background handling', async () => {
        const onError = await initializeWithoutKey()
        await startFlushThenTap({ ...verified(), verified: false })
        expect(onError).toHaveBeenCalledTimes(1)

        await capturedMessageHandler?.(challenge('jwt-1'), background)
        mockDecode.mockResolvedValue({ ...verified(), verified: false })
        await viewModel.processPendingChallenges()

        expect(onError).toHaveBeenCalledTimes(1)

        mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })
        mockDecode.mockResolvedValue(verified())
        await viewModel.processPendingChallenges()

        expect(mockPairingService.handlePairing).toHaveBeenCalledWith(
          expect.objectContaining({ expiresAt: EXP_SECONDS * 1000 })
        )
      })

      it('hands off without an expiry', async () => {
        await startFlushThenTap(verified())

        expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
        expect(mockPairingService.handlePairing.mock.calls[0][0].expiresAt).toBeUndefined()
      })
    })

    describe('a challenge kept for a missing key', () => {
      const keepWithoutKey = async (jwt: string, exp: number) => {
        const onError = await initializeWithoutKey()
        mockDecode.mockResolvedValue({ ...verified(jwt), verified: false, claims: { ...verified(jwt).claims, exp } })
        await capturedMessageHandler?.(challenge(jwt), background)
        await viewModel.processPendingChallenges()
        mockFetchJwk.mockResolvedValue({ kty: 'RSA', n: 'test', e: 'AQAB' })
        return onError
      }

      it('is dropped when a tapped challenge is handed off meanwhile', async () => {
        await keepWithoutKey('background', Date.now() / 1000 + 120)
        mockDecode.mockImplementation(async (jwt: string) => verified(jwt))

        await capturedMessageHandler?.(challenge('tapped'))
        await viewModel.processPendingChallenges()

        expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
        expect(mockPairingService.handlePairing).toHaveBeenCalledWith(
          expect.objectContaining({ pairingCode: 'tapped' })
        )
      })

      it('is not kept once it has expired', async () => {
        await keepWithoutKey('background', Date.now() / 1000 - 3600)
        mockDecode.mockResolvedValue(verified())

        await viewModel.processPendingChallenges()

        expect(mockPairingService.handlePairing).not.toHaveBeenCalled()
      })

      it('is still kept within the expiry leeway', async () => {
        await keepWithoutKey('background', Date.now() / 1000 - 30)
        mockDecode.mockResolvedValue(verified())

        await viewModel.processPendingChallenges()

        expect(mockPairingService.handlePairing).toHaveBeenCalledTimes(1)
      })
    })

    it('still alerts for a tapped challenge while no server key is available', async () => {
      const onError = await initializeWithoutKey()
      mockDecode.mockResolvedValue({ ...verified(), verified: false })

      await capturedMessageHandler?.(challenge('jwt-1'))

      expect(onError).toHaveBeenCalledTimes(1)
    })

    it('drops a captured challenge whose signature fails, with the existing error, and does not retry', async () => {
      const onError = jest.fn()
      viewModel.setErrorHandler(onError)
      mockDecode.mockResolvedValue({ ...verified(), verified: false })

      await capturedMessageHandler?.(challenge('jwt-1'), background)
      await viewModel.processPendingChallenges()
      await viewModel.processPendingChallenges()

      expect(onError).toHaveBeenCalledTimes(1)
      expect(onError.mock.calls[0][0].appEvent).toBe(AppEventCode.ERR_112_JWS_VERIFICATION_FAILED)
      expect(mockDecode).toHaveBeenCalledTimes(1)
    })

    it('keeps a captured challenge, with its expiry check, while the API client is not ready', async () => {
      await capturedMessageHandler?.(challenge('jwt-1'), background)
      mockGetBCSCApiClient.mockReturnValue(null)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).not.toHaveBeenCalled()

      mockGetBCSCApiClient.mockReturnValue(mockApiClient)
      await viewModel.processPendingChallenges()

      expect(mockPairingService.handlePairing).toHaveBeenCalledWith(
        expect.objectContaining({ expiresAt: EXP_SECONDS * 1000 })
      )
    })
  })

  // TODO: Remove these tests when BCWallet mode is deprecated and only BCSC remains
  describe('BCWallet mode - FCM service bypassed', () => {
    let bcWalletFcmService: jest.Mocked<FcmService>

    beforeEach(() => {
      bcWalletFcmService = {
        init: jest.fn(),
        destroy: jest.fn(),
        subscribe: jest.fn(),
      } as unknown as jest.Mocked<FcmService>
    })

    it('does not initialize FCM service in BCWallet mode', () => {
      const bcWalletViewModel = new FcmViewModel(
        bcWalletFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCWallet
      )

      bcWalletViewModel.initialize()

      expect(bcWalletFcmService.subscribe).not.toHaveBeenCalled()
      expect(bcWalletFcmService.init).not.toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.stringContaining('Skipping FCM initialization in BCWallet mode')
      )
    })

    it('does not fetch JWK in BCWallet mode', async () => {
      const bcWalletViewModel = new FcmViewModel(
        bcWalletFcmService,
        mockLogger as any,
        mockPairingService,
        mockVerificationResponseService,
        Mode.BCWallet
      )

      bcWalletViewModel.initialize()
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(mockFetchJwk).not.toHaveBeenCalled()
    })
  })
})
