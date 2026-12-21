import { AbstractBifoldLogger } from '@bifold/core'
import notifee from '@notifee/react-native'
import { getApp } from '@react-native-firebase/app'
import {
  FirebaseMessagingTypes,
  getInitialNotification,
  getMessaging,
  onMessage,
  onNotificationOpenedApp,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging'
import { AppState, Platform } from 'react-native'

export type StatusNotification = {
  bcsc_status_notification: string // JSON string of BCSCStatusNotificationClaims
  message: string
  title: string
}

export type BasicNotification = {
  title: string
  body: string
}

export type ChallengeNotification = {
  /** The raw JWT string to be decoded */
  jwt: string
}

// Decoded challenge result (returned from decodeLoginChallenge)
export type BCSCChallengeClaims = {
  aud: string
  bcsc_challenge: string
  bcsc_client_name: string
  exp: number
  iat: number
  iss: string
  jti: string
}

export type ChallengeResult = {
  claims: BCSCChallengeClaims
  verified: boolean
}

export enum FcmMessageType {
  Challenge = 'challenge',
  Status = 'status',
  Notification = 'notification',
  Unknown = 'unknown',
}

export enum FcmDeliverySource {
  Foreground = 'foreground',
  Background = 'background',
}

type FcmMessageBase = {
  rawMessage: FirebaseMessagingTypes.RemoteMessage
}

export type FcmChallengeMessage = FcmMessageBase & {
  type: FcmMessageType.Challenge
  data: ChallengeNotification
}

export type FcmStatusMessage = FcmMessageBase & {
  type: FcmMessageType.Status
  data: StatusNotification
}

export type FcmNotificationMessage = FcmMessageBase & {
  type: FcmMessageType.Notification
  data: BasicNotification
}

export type FcmUnknownMessage = FcmMessageBase & {
  type: FcmMessageType.Unknown
}

export type FcmMessage = FcmChallengeMessage | FcmStatusMessage | FcmNotificationMessage | FcmUnknownMessage

export type FcmMessageHandler = (message: FcmMessage, delivery?: FcmDeliveryContext) => void

export type FcmDeliveryContext = { source: FcmDeliverySource.Foreground } | { source: FcmDeliverySource.Background }

// A login request iOS still shows in Notification Centre
type DeliveredLoginRequest = { id: string; jwt: string; messageId?: string; deliveredAt: number }

/**
 * Lightweight pub-sub wrapper around Firebase Cloud Messaging so screens/view models
 * can react to FCM events without touching platform primitives directly.
 */
export class FcmService {
  private static readonly BCSC_CHALLENGE_REQUEST = 'bcsc_challenge_request'
  private static readonly BCSC_STATUS_NOTIFICATION = 'bcsc_status_notification'

  private readonly handlers = new Set<FcmMessageHandler>()
  private readonly logger?: AbstractBifoldLogger
  private foregroundSubscription?: () => void
  private notificationOpenedSubscription?: () => void
  private initialized = false
  private backgroundHandlerRegistered = false
  private suppressed = false
  private lastOpenedMessageId?: string

  constructor(logger?: AbstractBifoldLogger) {
    this.logger = logger
  }

  public async init(): Promise<void> {
    const app = getApp()
    const messagingInstance = getMessaging(app)

    if (!this.initialized) {
      this.initialized = true

      this.foregroundSubscription = onMessage(messagingInstance, (remoteMessage) => {
        this.emit(remoteMessage, { source: FcmDeliverySource.Foreground })
      })

      this.notificationOpenedSubscription = onNotificationOpenedApp(messagingInstance, (remoteMessage) => {
        this.lastOpenedMessageId = remoteMessage.messageId
        this.emit(remoteMessage)
      })

      this.registerBackgroundHandler()
    }

    // Handle when the user taps a notification that launches the app or a new Activity.
    // Without a resumed Activity, getInitialNotification silently resolves null.
    await this.waitForActive()
    const initialNotification = await getInitialNotification(messagingInstance)
    if (!initialNotification) {
      return
    }

    // Firebase also returns the last notification it already delivered through onNotificationOpenedApp
    if (initialNotification.messageId && initialNotification.messageId === this.lastOpenedMessageId) {
      return
    }

    this.logger?.info('[FcmService] Launch notification detected, emitting now')
    this.emit(initialNotification)
  }

  /**
   * Registers the handler for messages delivered while the app isn't in the foreground. Calls after the
   * first that succeeds do nothing: the library keeps one handler for the process, and `destroy` leaves it.
   */
  public registerBackgroundHandler(): void {
    if (this.backgroundHandlerRegistered) {
      return
    }

    // Also runs when a push starts the app's JS without mounting it (Android, app not running). A login
    // challenge is captured here and acted on once the app is next active; no other work happens in this
    // callback. The library requires a Promise back, hence not `async` without an await
    setBackgroundMessageHandler(getMessaging(getApp()), (remoteMessage) => {
      this.emit(remoteMessage, { source: FcmDeliverySource.Background })
      return Promise.resolve()
    })
    this.backgroundHandlerRegistered = true
  }

  /**
   * Emits the login requests iOS still shows in Notification Centre as background deliveries, and removes
   * them there, so a later read or tap can't hand the same request off again. iOS runs no app code for a
   * push to an app the user force-quit, and may not wake a backgrounded one, so this is how the app finds
   * a request the user didn't tap. Android keeps a push's data out of the notification it shows, so there
   * is nothing to read there.
   *
   * @returns Resolves once the requests have been emitted. A failed read or removal is logged, not thrown.
   */
  public async readDeliveredNotifications(): Promise<void> {
    // A suppressed emit is dropped, so the requests stay in Notification Centre for a later read
    if (Platform.OS !== 'ios' || this.suppressed) {
      return
    }

    try {
      const loginRequests = await this.getDeliveredLoginRequests()
      if (loginRequests.length === 0) {
        return
      }

      // Removed before emitting: if the removal fails nothing is emitted, and the next read tries again
      await notifee.cancelDisplayedNotifications(loginRequests.map(({ id }) => id))
      this.logger?.info(`[FcmService] Taking ${loginRequests.length} login request(s) from Notification Centre`)

      for (const { jwt, messageId } of loginRequests) {
        this.emit(
          { messageId, data: { [FcmService.BCSC_CHALLENGE_REQUEST]: jwt }, fcmOptions: {} },
          { source: FcmDeliverySource.Background }
        )
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger?.warn(`[FcmService] Failed to read delivered notifications: ${message}`)
    }
  }

  // Oldest first, so the newest is the one a background capture keeps
  private async getDeliveredLoginRequests(): Promise<DeliveredLoginRequest[]> {
    const delivered = await notifee.getDisplayedNotifications()

    return delivered
      .flatMap(({ id, date, notification }): DeliveredLoginRequest[] => {
        const jwt = notification.data?.[FcmService.BCSC_CHALLENGE_REQUEST]
        if (!id || typeof jwt !== 'string' || !jwt) {
          return []
        }

        // iOS reports `date` as epoch milliseconds, a number despite notifee's string type
        return [{ id, jwt, messageId: notification.remote?.messageId, deliveredAt: Number(date) || 0 }]
      })
      .sort((a, b) => a.deliveredAt - b.deliveredAt)
  }

  public destroy(): void {
    this.foregroundSubscription?.()
    this.foregroundSubscription = undefined
    this.notificationOpenedSubscription?.()
    this.notificationOpenedSubscription = undefined
    this.initialized = false
    this.suppressed = false
    this.lastOpenedMessageId = undefined
    this.handlers.clear()
  }

  private waitForActive(): Promise<void> {
    if (AppState.currentState === 'active') {
      return Promise.resolve()
    }

    return new Promise((resolve) => {
      const subscription = AppState.addEventListener('change', (nextAppState) => {
        if (nextAppState === 'active') {
          subscription.remove()
          resolve()
        }
      })
    })
  }

  public setSuppressed(value: boolean): void {
    this.suppressed = value
  }

  public subscribe(handler: FcmMessageHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private emit(remoteMessage: FirebaseMessagingTypes.RemoteMessage, delivery?: FcmDeliveryContext): void {
    // Log, but avoid leaking potentially sensitive data
    this.logger?.debug(
      `[FcmService] push notification received (keys: ${Object.keys(remoteMessage.data ?? {}).join(', ') || 'none'})`
    )

    if (this.suppressed) {
      this.logger?.debug('[FcmService] notification suppressed, skipping')
      return
    }

    const message = this.parseMessage(remoteMessage)
    this.handlers.forEach((handler) => handler(message, delivery))
  }

  private parseMessage(remoteMessage: FirebaseMessagingTypes.RemoteMessage): FcmMessage {
    const data = remoteMessage.data
    const notification = remoteMessage.notification

    if (data?.[FcmService.BCSC_CHALLENGE_REQUEST]) {
      return {
        rawMessage: remoteMessage,
        type: FcmMessageType.Challenge,
        data: {
          jwt: data[FcmService.BCSC_CHALLENGE_REQUEST] as string,
        },
      }
    }

    if (data?.[FcmService.BCSC_STATUS_NOTIFICATION]) {
      return {
        rawMessage: remoteMessage,
        type: FcmMessageType.Status,
        data: {
          bcsc_status_notification: data[FcmService.BCSC_STATUS_NOTIFICATION] as string,
          message: (data.message as string) || '',
          title: (data.title as string) || '',
        },
      }
    }

    // Generic notification (from Firebase console or similar)
    if (notification?.title && notification?.body) {
      return {
        rawMessage: remoteMessage,
        type: FcmMessageType.Notification,
        data: {
          title: notification.title,
          body: notification.body,
        },
      }
    }

    return {
      rawMessage: remoteMessage,
      type: FcmMessageType.Unknown,
    }
  }
}
