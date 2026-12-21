// Mock Firebase app (must be before imports that use it)
jest.mock('@react-native-firebase/app', () => ({
  getApp: jest.fn(() => ({})),
}))

// Mock Firebase messaging (modular API). Factory runs when mock is first required (before test body).
// Create state in factory and attach to global so tests can read/write it.
jest.mock('@react-native-firebase/messaging', () => {
  const state = {
    onMessageCallback: null as (() => void) | null,
    onNotificationOpenedAppCallback: null as (() => void) | null,
    initialNotification: null,
  }
  ;(globalThis as any).__fcmServiceTestMockState = state

  const mockOnMessage = jest.fn((_messaging: unknown, callback: () => void) => {
    state.onMessageCallback = callback
    return jest.fn()
  })
  const mockOnNotificationOpenedApp = jest.fn((_messaging: unknown, callback: () => void) => {
    state.onNotificationOpenedAppCallback = callback
    return jest.fn()
  })
  const mockGetInitialNotification = jest.fn(() => Promise.resolve(state.initialNotification))
  const mockSetBackgroundMessageHandler = jest.fn()

  return {
    __esModule: true,
    getMessaging: jest.fn(() => ({})),
    onMessage: mockOnMessage,
    onNotificationOpenedApp: mockOnNotificationOpenedApp,
    getInitialNotification: mockGetInitialNotification,
    setBackgroundMessageHandler: mockSetBackgroundMessageHandler,
  }
})
jest.mock('@notifee/react-native')

import notifee from '@notifee/react-native'
import * as messaging from '@react-native-firebase/messaging'
import { AppState, Platform } from 'react-native'
import { FcmDeliverySource, FcmMessageType, FcmService } from './fcm-service'

const messagingMock = messaging as jest.Mocked<typeof messaging>

const mockState = (globalThis as any).__fcmServiceTestMockState as {
  onMessageCallback: ((m: unknown) => void) | null
  onNotificationOpenedAppCallback: ((m: unknown) => void) | null
  initialNotification: unknown
}

describe('FcmService', () => {
  let service: FcmService

  beforeEach(() => {
    mockState.onMessageCallback = null
    mockState.onNotificationOpenedAppCallback = null
    mockState.initialNotification = null
    messagingMock.onMessage.mockClear()
    messagingMock.onNotificationOpenedApp.mockClear()
    messagingMock.getInitialNotification.mockClear()
    messagingMock.setBackgroundMessageHandler.mockClear()
    messagingMock.getMessaging.mockClear()
    AppState.currentState = 'active'
    service = new FcmService()
  })

  afterEach(() => {
    service.destroy()
  })

  describe('subscribe', () => {
    it('adds handler and returns unsubscribe function', async () => {
      const handler = jest.fn()

      const unsubscribe = service.subscribe(handler)
      await service.init()

      expect(typeof unsubscribe).toBe('function')

      mockState.onMessageCallback?.({ data: { bcsc_challenge_request: 'jwt' }, notification: undefined })

      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({ type: FcmMessageType.Challenge, data: { jwt: 'jwt' } }),
        {
          source: FcmDeliverySource.Foreground,
        }
      )
    })

    it('removes handler when unsubscribe is called', async () => {
      const handler = jest.fn()
      const unsubscribe = service.subscribe(handler)
      await service.init()

      unsubscribe()
      mockState.onMessageCallback?.({ data: { bcsc_challenge_request: 'jwt' }, notification: undefined })

      expect(handler).not.toHaveBeenCalled()
    })
  })

  describe('init', () => {
    it('sets up foreground message listener', async () => {
      await service.init()

      expect(mockState.onMessageCallback).not.toBeNull()
    })

    it('is idempotent - calling init multiple times only initializes once', async () => {
      await service.init()
      await service.init()
      await service.init()

      expect(messagingMock.onMessage).toHaveBeenCalledTimes(1)
    })
  })

  describe('background messages', () => {
    const challengeMessage = { data: { bcsc_challenge_request: 'jwt' }, notification: undefined }
    const registeredBackgroundHandler = async (message: unknown) => {
      const handler = messagingMock.setBackgroundMessageHandler.mock.calls[0][1] as (m: unknown) => Promise<unknown>
      await handler(message)
    }

    it('emits the parsed challenge with background delivery', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()

      await registeredBackgroundHandler(challengeMessage)

      expect(handler).toHaveBeenCalledWith(
        { rawMessage: challengeMessage, type: FcmMessageType.Challenge, data: { jwt: 'jwt' } },
        { source: FcmDeliverySource.Background }
      )
    })

    it('emits nothing while suppressed', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()
      service.setSuppressed(true)

      await registeredBackgroundHandler(challengeMessage)

      expect(handler).not.toHaveBeenCalled()
    })

    it('registers the handler once across repeated registrations and init', async () => {
      service.registerBackgroundHandler()
      service.registerBackgroundHandler()
      await service.init()

      expect(messagingMock.setBackgroundMessageHandler).toHaveBeenCalledTimes(1)
    })

    it('emits through a handler registered before init', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      service.registerBackgroundHandler()

      await registeredBackgroundHandler(challengeMessage)

      expect(handler).toHaveBeenCalledWith(
        { rawMessage: challengeMessage, type: FcmMessageType.Challenge, data: { jwt: 'jwt' } },
        { source: FcmDeliverySource.Background }
      )
    })

    it('registers on a later call when the first one throws', () => {
      messagingMock.getMessaging.mockImplementationOnce(() => {
        throw new Error('Firebase not ready')
      })

      expect(() => service.registerBackgroundHandler()).toThrow('Firebase not ready')
      service.registerBackgroundHandler()

      expect(messagingMock.setBackgroundMessageHandler).toHaveBeenCalledTimes(1)
    })
  })

  describe('readDeliveredNotifications', () => {
    const mockGetDisplayed = notifee.getDisplayedNotifications as jest.Mock
    const mockCancelDisplayed = notifee.cancelDisplayedNotifications as jest.Mock
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }

    const loginRequest = (id: string, date: number | string | undefined, jwt: string) => ({
      id,
      date,
      notification: {
        id,
        title: 'Login request',
        body: 'Log in to Test Service',
        data: { bcsc_challenge_request: jwt },
        remote: { messageId: `message-${id}`, senderId: 'sender' },
      },
    })
    const challengeFor = (jwt: string) => expect.objectContaining({ type: FcmMessageType.Challenge, data: { jwt } })
    const background = { source: FcmDeliverySource.Background }

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios')
      mockGetDisplayed.mockResolvedValue([])
      mockCancelDisplayed.mockResolvedValue(undefined)
      service = new FcmService(logger as any)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('emits each login request as a background delivery, oldest first', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockGetDisplayed.mockResolvedValue([
        loginRequest('login-new', 2000, 'jwt-new'),
        { id: 'status', date: 1500, notification: { data: { bcsc_status_notification: '{}' } } },
        { id: 'reminder', date: 1500, notification: { title: 'Finish verifying' } },
        { date: 1500, notification: { data: { bcsc_challenge_request: 'jwt-without-id' } } },
        { id: 'not-a-jwt', date: 1500, notification: { data: { bcsc_challenge_request: { nested: true } } } },
        loginRequest('login-old', '1000', 'jwt-old'),
      ])

      await service.readDeliveredNotifications()

      expect(handler.mock.calls).toEqual([
        [
          {
            rawMessage: { messageId: 'message-login-old', data: { bcsc_challenge_request: 'jwt-old' }, fcmOptions: {} },
            type: FcmMessageType.Challenge,
            data: { jwt: 'jwt-old' },
          },
          background,
        ],
        [challengeFor('jwt-new'), background],
      ])
    })

    it('treats a login request without a date as the oldest', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockGetDisplayed.mockResolvedValue([
        loginRequest('dated', 1000, 'jwt-dated'),
        loginRequest('undated', undefined, 'jwt-undated'),
      ])

      await service.readDeliveredNotifications()

      expect(handler.mock.calls).toEqual([
        [challengeFor('jwt-undated'), background],
        [challengeFor('jwt-dated'), background],
      ])
    })

    it('removes exactly the login requests from Notification Centre, before emitting them', async () => {
      const calls: string[] = []
      service.subscribe(() => calls.push('emit'))
      mockCancelDisplayed.mockImplementation(async () => {
        calls.push('remove')
      })
      mockGetDisplayed.mockResolvedValue([
        loginRequest('login-a', 1000, 'jwt-a'),
        { id: 'status', date: 1500, notification: { data: { bcsc_status_notification: '{}' } } },
        loginRequest('login-b', 2000, 'jwt-b'),
      ])

      await service.readDeliveredNotifications()

      expect(mockCancelDisplayed).toHaveBeenCalledTimes(1)
      expect(mockCancelDisplayed).toHaveBeenCalledWith(['login-a', 'login-b'])
      expect(calls).toEqual(['remove', 'emit', 'emit'])
    })

    it('leaves Notification Centre alone when it holds no login request', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockGetDisplayed.mockResolvedValue([
        { id: 'status', date: 1500, notification: { data: { bcsc_status_notification: '{}' } } },
      ])

      await service.readDeliveredNotifications()

      // Called without ids, notifee would remove every notification the app has delivered
      expect(mockCancelDisplayed).not.toHaveBeenCalled()
      expect(handler).not.toHaveBeenCalled()
    })

    it('reads nothing on Android, which keeps a push data out of the notification it shows', async () => {
      jest.replaceProperty(Platform, 'OS', 'android')

      await service.readDeliveredNotifications()

      expect(mockGetDisplayed).not.toHaveBeenCalled()
      expect(mockCancelDisplayed).not.toHaveBeenCalled()
    })

    it('leaves the login requests in place while suppressed', async () => {
      service.setSuppressed(true)
      mockGetDisplayed.mockResolvedValue([loginRequest('login', 1000, 'jwt')])

      await service.readDeliveredNotifications()

      expect(mockGetDisplayed).not.toHaveBeenCalled()
      expect(mockCancelDisplayed).not.toHaveBeenCalled()
    })

    it('logs a failed read and emits nothing', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockGetDisplayed.mockRejectedValue(new Error('read failed'))

      await expect(service.readDeliveredNotifications()).resolves.toBeUndefined()

      expect(handler).not.toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalledWith('[FcmService] Failed to read delivered notifications: read failed')
    })

    it('emits nothing when the removal fails, so the next read takes the requests again', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockGetDisplayed.mockResolvedValue([loginRequest('login', 1000, 'jwt')])
      mockCancelDisplayed.mockRejectedValue('removal failed')

      await service.readDeliveredNotifications()

      expect(handler).not.toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalledWith('[FcmService] Failed to read delivered notifications: removal failed')
    })

    it('logs the number of requests taken, not their content', async () => {
      mockGetDisplayed.mockResolvedValue([loginRequest('login', 1000, 'secret-jwt')])

      await service.readDeliveredNotifications()

      const logged = [...logger.info.mock.calls, ...logger.debug.mock.calls].map(([line]) => line).join('\n')
      expect(logged).toContain('Taking 1 login request(s) from Notification Centre')
      expect(logged).not.toContain('secret-jwt')
    })
  })

  describe('destroy', () => {
    it('clears handlers and resets initialized state', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()

      service.destroy()

      // After destroy, a new init should work (proving initialized was reset)
      messagingMock.onMessage.mockClear()
      await service.init()
      expect(messagingMock.onMessage).toHaveBeenCalledTimes(1)
    })
  })

  describe('message parsing', () => {
    beforeEach(async () => {
      await service.init()
    })

    it('parses challenge message type', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { bcsc_challenge_request: 'test-jwt-token' },
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Challenge,
          data: { jwt: 'test-jwt-token' },
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('parses status message type', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { bcsc_status_notification: 'approved', title: 'Status Update', message: 'Your account is approved' },
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Status,
          data: {
            bcsc_status_notification: 'approved',
            title: 'Status Update',
            message: 'Your account is approved',
          },
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('parses notification message type (notification only)', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: undefined,
        notification: { title: 'Test Title', body: 'Test Body' },
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Notification,
          data: { title: 'Test Title', body: 'Test Body' },
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('parses notification message type (with data)', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { custom: 'data' },
        notification: { title: 'Test', body: 'Body' },
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Notification,
          data: { title: 'Test', body: 'Body' },
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('parses unknown message type when no data or notification', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: undefined,
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Unknown,
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('parses unknown message type for data-only without recognized keys', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { some_random_key: 'value' },
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Unknown,
        },
        { source: FcmDeliverySource.Foreground }
      )
    })

    it('notifies all subscribed handlers', () => {
      const handler1 = jest.fn()
      const handler2 = jest.fn()
      service.subscribe(handler1)
      service.subscribe(handler2)

      const remoteMessage = {
        data: { bcsc_challenge_request: 'jwt' },
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler1).toHaveBeenCalled()
      expect(handler2).toHaveBeenCalled()
    })
  })

  describe('notification opened from background', () => {
    it('sets up notification opened listener', async () => {
      await service.init()

      expect(messagingMock.onNotificationOpenedApp).toHaveBeenCalledTimes(1)
      expect(mockState.onNotificationOpenedAppCallback).not.toBeNull()
    })

    it('processes notification when user taps from background', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()

      const remoteMessage = {
        data: { bcsc_challenge_request: 'test-jwt' },
        notification: undefined,
      }

      mockState.onNotificationOpenedAppCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Challenge,
          data: { jwt: 'test-jwt' },
        },
        undefined
      )
    })
  })

  describe('initial notification (app launched from killed state)', () => {
    it('processes initial notification if present', async () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { bcsc_status_notification: 'approved', title: 'Status', message: 'Approved' },
        notification: undefined,
      }
      mockState.initialNotification = remoteMessage

      await service.init()

      expect(messagingMock.getInitialNotification).toHaveBeenCalledTimes(1)
      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Status,
          data: {
            bcsc_status_notification: 'approved',
            title: 'Status',
            message: 'Approved',
          },
        },
        undefined
      )
    })

    it('does not call handler when no initial notification', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      mockState.initialNotification = null

      await service.init()

      expect(messagingMock.getInitialNotification).toHaveBeenCalledTimes(1)
      expect(handler).not.toHaveBeenCalled()
    })

    it('waits for a resumed Activity before reading the initial notification', async () => {
      let appStateCallback: ((state: string) => void) | undefined
      const remove = jest.fn()
      AppState.currentState = 'background'
      const addEventSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_, callback) => {
        appStateCallback = callback as (state: string) => void
        return { remove } as any
      })

      const initPromise = service.init()

      expect(messagingMock.getInitialNotification).not.toHaveBeenCalled()
      expect(mockState.onMessageCallback).not.toBeNull()

      appStateCallback?.('inactive')
      expect(remove).not.toHaveBeenCalled()

      appStateCallback?.('active')
      await initPromise

      expect(remove).toHaveBeenCalledTimes(1)
      expect(messagingMock.getInitialNotification).toHaveBeenCalledTimes(1)
      addEventSpy.mockRestore()
    })
  })

  describe('when the app remounts in a surviving JS runtime', () => {
    const challenge = (messageId: string) => ({
      messageId,
      data: { bcsc_challenge_request: `jwt-${messageId}` },
      notification: undefined,
    })

    it('emits the notification that started the new Activity without adding listeners', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()

      mockState.initialNotification = challenge('second')
      await service.init()

      expect(handler).toHaveBeenCalledTimes(1)
      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ data: { jwt: 'jwt-second' } }), undefined)
      expect(messagingMock.onMessage).toHaveBeenCalledTimes(1)
      expect(messagingMock.onNotificationOpenedApp).toHaveBeenCalledTimes(1)
      expect(messagingMock.setBackgroundMessageHandler).toHaveBeenCalledTimes(1)
    })

    it('does not replay a notification already delivered through onNotificationOpenedApp', async () => {
      const handler = jest.fn()
      service.subscribe(handler)
      await service.init()

      mockState.onNotificationOpenedAppCallback?.(challenge('first'))
      expect(handler).toHaveBeenCalledTimes(1)

      // Firebase keeps this notification after onNewIntent until getInitialNotification reads it
      mockState.initialNotification = challenge('first')
      await service.init()

      expect(handler).toHaveBeenCalledTimes(1)
    })
  })

  describe('suppression', () => {
    beforeEach(async () => {
      await service.init()
    })

    it('does not notify handlers when suppressed', () => {
      const handler = jest.fn()
      service.subscribe(handler)
      service.setSuppressed(true)

      mockState.onMessageCallback?.({
        data: { bcsc_challenge_request: 'test-jwt' },
        notification: undefined,
      })

      expect(handler).not.toHaveBeenCalled()
    })

    it('resumes notifying handlers after unsuppressed', () => {
      const handler = jest.fn()
      service.subscribe(handler)
      service.setSuppressed(true)

      mockState.onMessageCallback?.({
        data: { bcsc_challenge_request: 'test-jwt' },
        notification: undefined,
      })
      expect(handler).not.toHaveBeenCalled()

      service.setSuppressed(false)
      mockState.onMessageCallback?.({
        data: { bcsc_challenge_request: 'test-jwt' },
        notification: undefined,
      })
      expect(handler).toHaveBeenCalledTimes(1)
    })
  })

  describe('status message edge cases', () => {
    beforeEach(async () => {
      await service.init()
    })

    it('handles status notification with missing title and message', () => {
      const handler = jest.fn()
      service.subscribe(handler)

      const remoteMessage = {
        data: { bcsc_status_notification: 'pending' },
        notification: undefined,
      }

      mockState.onMessageCallback?.(remoteMessage)

      expect(handler).toHaveBeenCalledWith(
        {
          rawMessage: remoteMessage,
          type: FcmMessageType.Status,
          data: {
            bcsc_status_notification: 'pending',
            title: '',
            message: '',
          },
        },
        { source: FcmDeliverySource.Foreground }
      )
    })
  })
})
