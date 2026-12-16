import { Mode } from '@/constants'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { BCSCEventTypes } from '@/events/eventTypes'
import { toDecodeAppError } from '@bcsc-theme/utils/native-error-map'
import { AbstractBifoldLogger } from '@bifold/core'
import notifee, { AndroidImportance } from '@notifee/react-native'
import { getApp } from '@react-native-firebase/app'
import { getMessaging, getToken } from '@react-native-firebase/messaging'
import { AppState, DeviceEventEmitter, Platform } from 'react-native'
import { decodeLoginChallenge, JWK } from 'react-native-bcsc-core'
import { getBCSCApiClient } from '../../contexts/BCSCApiClientContext'
import { isVerificationRequestReviewed } from '../../utils/id-token'
import { isPairingExpired, PairingService } from '../pairing'
import { VerificationResponseService } from '../verification-response'
import {
  BasicNotification,
  BCSCChallengeClaims,
  ChallengeNotification,
  FcmDeliveryContext,
  FcmDeliverySource,
  FcmMessage,
  FcmMessageType,
  FcmService,
  StatusNotification,
} from './services/fcm-service'

// Notification channel settings can't change after creation. Keep this id so existing installs keep
// the channel (and any changes the user made to it).
const FOREGROUND_CHANNEL_ID = 'bcsc_foreground_notifications'
const FOREGROUND_CHANNEL_NAME = 'BCSC Notifications'

// A challenge held for later. `capturedInBackground` marks one that arrived while the app was
// backgrounded: it is checked against its own expiry when handed off, since it may sit for a while.
type QueuedChallenge = ChallengeNotification & { capturedInBackground?: boolean }

// Native decode reports a missing `exp` as 0
const expiryOf = (claims: BCSCChallengeClaims): number | undefined =>
  Number.isFinite(claims.exp) && claims.exp > 0 ? claims.exp * 1000 : undefined

/**
 * ViewModel for handling Firebase Cloud Messaging events.
 * Decodes JWT challenges and delegates pairing requests to PairingService.
 */
export class FcmViewModel {
  private serverJwk: JWK | null = null
  private lastJwkBaseUrl: string | null = null
  private initialized = false
  private subscribed = false
  private onError?: (error: AppError) => void
  private pendingChallenges: QueuedChallenge[] = []
  // JWTs between entering handleChallengeRequest and handing off or failing, so a second arrival of the
  // same challenge (tap and background capture) does not hand it off twice
  private readonly challengesInFlight = new Set<string>()
  // In-flight JWTs a tap or foreground push arrived for: the run in progress then follows tap semantics
  private readonly challengesTapped = new Set<string>()
  // Handed-off JWTs, with their expiry, so the same request arriving after its hand-off finished (Notification
  // Centre still showing it, a second read, or a tap landing after a read) doesn't open it again
  private readonly challengesHandedOff = new Map<string, number | undefined>()
  private isCardExpired = false

  /**
   * @param fcmService - Firebase Cloud Messaging service
   * @param logger - Logger instance
   * @param pairingService - Service for handling pairing requests
   * @param verificationResponseService - Service for handling verification response notifications
   * @param mode - App mode (BCSC or BCWallet). Local notifications are only shown in BCSC mode.
   */
  constructor(
    private readonly fcmService: FcmService,
    private readonly logger: AbstractBifoldLogger,
    private readonly pairingService: PairingService,
    private readonly verificationResponseService: VerificationResponseService,
    private readonly mode: Mode = Mode.BCSC
  ) {}

  /**
   * Sets a callback for handling errors that need to be surfaced to the user.
   * This bridges the non-React ViewModel to the React alert system.
   */
  public setErrorHandler(handler: (error: AppError) => void) {
    this.onError = handler
  }

  public setCardExpired(isExpired: boolean) {
    this.isCardExpired = isExpired
  }

  /**
   * Starts capturing login challenges delivered while the app isn't in the foreground, without waiting for
   * `initialize`. A push to an Android app that isn't running starts its JS without mounting `<App>`, so
   * this has to run at module scope (`createFcm`). BCSC only, like the rest of the FCM handling.
   */
  public registerBackgroundCapture() {
    if (this.mode !== Mode.BCSC) {
      return
    }

    // Runs at module scope, where a throw would stop the app from starting
    try {
      this.ensureSubscribed()
      this.fcmService.registerBackgroundHandler()
    } catch (error) {
      this.logger.error('[FcmViewModel] Failed to register the background capture', error as Error)
    }
  }

  public initialize() {
    if (this.initialized) {
      this.logger.info('[FcmViewModel] Already initialized, checking for a launch notification')
      if (this.mode === Mode.BCSC) {
        void this.initFcmService()
      }
      return
    }
    this.initialized = true

    // Early return in BCWallet mode, we don't process FCM
    // messages the OS handles notifications
    if (this.mode !== Mode.BCSC) {
      this.logger.info('[FcmViewModel] Skipping FCM initialization in BCWallet mode - OS handles notifications')
      return
    }

    this.logger.info('[FcmViewModel] Initializing...')

    // Subscribe BEFORE init so we don't miss any messages
    this.ensureSubscribed()
    void this.initFcmService()
    this.logger.info('[FcmViewModel] FCM service initialized')
    // Pre-fetch the server JWK for signature verification (if API client is ready)
    void this.fetchServerJwk()
    void this.logFcmToken()
  }

  // Both the module-scope background capture and initialize() need the subscription, and a second one
  // would handle every message twice
  private ensureSubscribed() {
    if (this.subscribed) {
      return
    }

    this.fcmService.subscribe(this.handleMessage.bind(this))
    this.subscribed = true
    this.logger.info('[FcmViewModel] Subscribed to FCM service')
  }

  private async initFcmService(): Promise<void> {
    try {
      await this.fcmService.init()
    } catch (error) {
      this.logger.error('[FcmViewModel] Failed to initialize FCM service', error as Error)
    }
  }

  private async logFcmToken(): Promise<void> {
    try {
      const messagingInstance = getMessaging(getApp())
      const token = await getToken(messagingInstance)
      this.logger.debug(`[FcmViewModel] FCM Token: ${token}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger.warn(`[FcmViewModel] Failed to retrieve FCM token for logging: ${message}`)
    }
  }

  private async handleMessage(message: FcmMessage, delivery?: FcmDeliveryContext) {
    this.logger.info(
      `[FcmViewModel] Received FCM message: type=${message.type}, delivery=${delivery?.source ?? 'unknown'}`
    )

    if (delivery?.source === FcmDeliverySource.Background) {
      // Nothing else runs in the background: no key fetch, token refresh or error alert
      if (message.type === FcmMessageType.Challenge) {
        this.captureBackgroundChallenge(message.data)
      }
      return
    }

    switch (message.type) {
      case FcmMessageType.Challenge:
        this.pendingChallenges = this.pendingChallenges.filter((queued) => queued.jwt !== message.data.jwt)
        await this.handleChallengeRequest(message.data)
        break
      case FcmMessageType.Status:
        this.logger.info(`[FcmViewModel] Message: ${JSON.stringify(message)}`)
        await this.handleStatusNotification(message.data, delivery)
        break
      case FcmMessageType.Notification:
        this.logger.info(`[FcmViewModel] Handling generic notification`)
        this.handleGenericNotification(message.data)
        break
      default:
        this.logger.warn(`[FcmViewModel] Unknown message type`)
    }
  }

  /**
   * Holds a challenge that arrived while the app was backgrounded until the app is active again. Only
   * the newest is kept, as the pairing flow has a single pending slot.
   */
  private captureBackgroundChallenge({ jwt }: ChallengeNotification) {
    if (
      this.challengesInFlight.has(jwt) ||
      this.challengesHandedOff.has(jwt) ||
      this.pendingChallenges.some((queued) => queued.jwt === jwt)
    ) {
      return
    }

    this.pendingChallenges = this.pendingChallenges.filter((queued) => !queued.capturedInBackground)
    this.pendingChallenges.push({ jwt, capturedInBackground: true })
    this.logger.info('[FcmViewModel] Captured a login challenge received in the background')

    // The app may have opened between delivery and this callback, so nothing else would drain it
    if (AppState.currentState === 'active') {
      void this.drainPendingChallenges()
    }
  }

  private async handleChallengeRequest(data: QueuedChallenge) {
    if (this.challengesHandedOff.has(data.jwt)) {
      this.logger.info('[FcmViewModel] Challenge already handed off, skipping duplicate')
      return
    }

    if (this.challengesInFlight.has(data.jwt)) {
      this.logger.info('[FcmViewModel] Challenge already being processed, skipping duplicate')
      if (!data.capturedInBackground) {
        this.challengesTapped.add(data.jwt)
      }
      return
    }

    this.challengesInFlight.add(data.jwt)
    try {
      await this.verifyAndPairChallenge(data)
    } finally {
      this.challengesInFlight.delete(data.jwt)
      this.challengesTapped.delete(data.jwt)
    }
  }

  // Read after each await, as a tap can arrive while a background capture is being processed
  private isBackgroundCapture(data: QueuedChallenge): boolean {
    return data.capturedInBackground === true && !this.challengesTapped.has(data.jwt)
  }

  private async verifyAndPairChallenge(data: QueuedChallenge) {
    const { jwt } = data
    this.logger.info(`[FcmViewModel] Processing challenge request`)

    // If the mobile card is expired, we don't want to be handling any login challenges
    if (this.isCardExpired) {
      this.logger.info('[FcmViewModel] Card is expired, dropping challenge')
      const appError = AppError.fromErrorDefinition(ErrorRegistry.CARD_STATUS_EXPIRED)
      this.logger.warn(`[FcmViewModel] [${appError.appEvent}] Card is expired, cannot process login challenge`)
      this.onError?.(appError)
      return
    }

    try {
      const apiClient = getBCSCApiClient()

      if (!apiClient) {
        this.logger.info(
          `[FcmViewModel] API client not ready, save for later. (Current count: ${this.pendingChallenges.length})`
        )
        this.pendingChallenges.push(data)
        return
      }

      const envChanged = apiClient && this.lastJwkBaseUrl && this.lastJwkBaseUrl !== apiClient.baseURL

      if (!this.serverJwk || envChanged) {
        this.logger.info('[FcmViewModel] JWK not available or environment changed, fetching now...')
        await this.fetchServerJwk()
      }

      const result = await decodeLoginChallenge(jwt, this.serverJwk ?? undefined)

      this.logger.info(
        `[FcmViewModel] Challenge decoded: verified=${result.verified}, client=${result.claims.bcsc_client_name}`
      )

      const expiresAt = this.getExpiry(data, result.claims)

      if (!result.verified) {
        this.handleUnverifiedChallenge(data, expiresAt)
        return
      }

      const serviceTitle = result.claims.bcsc_client_name
      const pairingCode = result.claims.bcsc_challenge

      if (!serviceTitle || !pairingCode) {
        this.logger.error('[FcmViewModel] Challenge missing required fields (bcsc_client_name or bcsc_challenge)')
        return
      }

      this.logger.info(`[FcmViewModel] Injecting challenge into pairing flow: ${serviceTitle}`)
      this.pairingService.handlePairing({
        serviceTitle,
        pairingCode,
        source: 'fcm',
        expiresAt,
      })
      this.rememberHandedOff(jwt, expiryOf(result.claims))
      this.supersedeBackgroundCaptures(data)
    } catch (error) {
      // An unusable server key or a verifier that could not run keeps its own code (ERR_111 /
      // ERR_113) and reaches the user through the handler, as a signature mismatch does above.
      const appError = toDecodeAppError(error, ErrorRegistry.CLAIMS_SET_ERROR)
      appError.handled = true
      const causeMessage = error instanceof Error ? error.message : String(error)
      this.logger.error(`[FcmViewModel] [${appError.appEvent}] Failed to decode challenge: ${causeMessage}`, appError)
      this.onError?.(appError)
    }
  }

  // Missing key and failed signature are different errors. A background capture without a key is
  // retried silently, as an alert would repeat on every foreground.
  private handleUnverifiedChallenge(data: QueuedChallenge, expiresAt: number | undefined) {
    if (!this.serverJwk && this.isBackgroundCapture(data)) {
      if (isPairingExpired(expiresAt)) {
        this.logger.info('[FcmViewModel] Background challenge expired before it could be verified, dropping')
        return
      }

      this.requeueBackgroundChallenge(data)
      this.logger.warn('[FcmViewModel] JWK unavailable, keeping background challenge for the next attempt')
      return
    }

    if (!this.serverJwk) {
      const appError = AppError.fromErrorDefinition(ErrorRegistry.MISSING_JWK_ERROR)
      this.logger.warn(`[FcmViewModel] [${appError.appEvent}] JWK unavailable, cannot verify JWS`)
      this.onError?.(appError)
      return
    }

    const appError = AppError.fromErrorDefinition(ErrorRegistry.JWS_VERIFICATION_FAILED)
    this.logger.warn(`[FcmViewModel] [${appError.appEvent}] JWS verification failed`)
    this.onError?.(appError)
  }

  // Only a challenge captured in the background expires
  private getExpiry(data: QueuedChallenge, claims: BCSCChallengeClaims): number | undefined {
    return this.isBackgroundCapture(data) ? expiryOf(claims) : undefined
  }

  // A tapped or foreground challenge is the newest the user has acted on, so a background one still
  // waiting for a key must not open over it later
  private supersedeBackgroundCaptures(handedOff: QueuedChallenge) {
    if (!this.isBackgroundCapture(handedOff)) {
      this.pendingChallenges = this.pendingChallenges.filter((queued) => !queued.capturedInBackground)
    }
  }

  // Kept until the request expires, when the expiry check drops a capture of it anyway. One without an
  // expiry is kept for the life of the process, as nothing else would stop it
  private rememberHandedOff(jwt: string, expiresAt: number | undefined) {
    for (const [handedOff, handedOffExpiresAt] of this.challengesHandedOff) {
      if (isPairingExpired(handedOffExpiresAt)) {
        this.challengesHandedOff.delete(handedOff)
      }
    }
    this.challengesHandedOff.set(jwt, expiresAt)
  }

  private async handleStatusNotification(data: StatusNotification, delivery?: FcmDeliveryContext) {
    this.logger.info(`[FcmViewModel] Status notification received: ${JSON.stringify(data)}`)

    if (delivery?.source === FcmDeliverySource.Foreground && data.title && data.message) {
      await this.showForegroundNotification(data.title, data.message)
    }

    if (isVerificationRequestReviewed(data)) {
      this.logger.info('[FcmViewModel] Verification request reviewed, delegating to VerificationResponseService')
      this.verificationResponseService.handleRequestReviewed()
      return
    }

    // Refresh tokens run here to handle scenarios of the account being deactivated from another service
    // Refresh token and dispatch an event so system checks re run with new claims and can handle the new state
    await this.refreshTokens()
  }

  /**
   * Refreshes OAuth tokens using the current refresh token.
   * Emits a TOKENS_REFRESHED event so React components can update their state.
   */
  private async refreshTokens(): Promise<void> {
    try {
      const apiClient = getBCSCApiClient()

      if (!apiClient?.tokens?.refresh_token) {
        this.logger.warn('[FcmViewModel] Cannot refresh tokens - no API client or refresh token available')
        return
      }

      await apiClient.getTokensForRefreshToken(apiClient.tokens.refresh_token)
      this.logger.info('[FcmViewModel] Tokens refreshed successfully after status notification')

      // Emit event so useSystemChecks can react to the new tokens
      DeviceEventEmitter.emit(BCSCEventTypes.TOKENS_REFRESHED)
    } catch (error) {
      this.logger.error(`[FcmViewModel] Failed to refresh tokens: ${error}`)
    }
  }

  /**
   * A push with a notification payload but no `bcsc_*` data key isn't ours - in practice it's the
   * DIDComm mediator telling us a message is waiting. The OS already shows those while the app is
   * backgrounded, and while it's in the foreground the mediator's message is picked up by the agent
   * anyway, so we never re-present them.
   */
  private handleGenericNotification(data: BasicNotification) {
    this.logger.info(
      `[FcmViewModel] Notification not owned by BCSC backend (likely mediator), not displaying: "${data.title}"`
    )
  }

  /**
   * Displays an IAS notification that arrived while the app was in the foreground, where neither
   * platform presents it for us: Android never shows a foreground FCM payload, and iOS no longer
   * does either since `messaging_ios_foreground_presentation_options` is empty (that config is
   * all-or-nothing, so leaving it on would also surface mediator notifications).
   *
   * Both platforms use notifee: on iOS its presentation options bypass the empty messaging config, and
   * on Android its channels are silent by default, so the channel sets the sound explicitly.
   */
  private async showForegroundNotification(title: string, body: string): Promise<void> {
    this.logger.info(`[FcmViewModel] Showing local notification: title="${title}", body="${body}"`)
    try {
      if (Platform.OS === 'android') {
        await notifee.createChannel({
          id: FOREGROUND_CHANNEL_ID,
          name: FOREGROUND_CHANNEL_NAME,
          description: 'Notifications displayed while app is in foreground',
          importance: AndroidImportance.HIGH,
          sound: 'default',
          vibration: false,
          lights: false,
        })
      }
      await notifee.displayNotification({
        title,
        body,
        ios: { sound: 'default', foregroundPresentationOptions: { banner: true, list: true, sound: true } },
        android: {
          channelId: FOREGROUND_CHANNEL_ID,
          smallIcon: 'ic_notification',
          importance: AndroidImportance.HIGH,
          showTimestamp: true,
          pressAction: { id: 'default' },
        },
      })
      this.logger.info(`[FcmViewModel] Local notification shown successfully`)
    } catch (error) {
      this.logger.error(`[FcmViewModel] Failed to show local notification: ${error}`)
    }
  }

  private async fetchServerJwk(): Promise<void> {
    try {
      const apiClient = getBCSCApiClient()

      if (!apiClient) {
        this.logger.info('[FcmViewModel] API client not available yet, will retry on next challenge')
        return
      }

      if (this.lastJwkBaseUrl && this.lastJwkBaseUrl !== apiClient.baseURL) {
        this.logger.info('[FcmViewModel] Environment changed, clearing cached JWK')
        this.serverJwk = null
      }

      const jwk = await apiClient.fetchJwk()

      if (jwk) {
        this.serverJwk = jwk
        this.lastJwkBaseUrl = apiClient.baseURL
        this.logger.info(`[FcmViewModel] Server JWK fetched successfully from ${apiClient.baseURL}`)
      } else {
        // Construct AppError for analytics tracking (auto-tracked on creation); not thrown, so no `handled` flag needed
        const appError = AppError.fromErrorDefinition(ErrorRegistry.MISSING_JWK_ERROR)
        this.logger.warn(
          `[FcmViewModel] [${appError.appEvent}] No keys found in JWKS response - JWT verification will be skipped`
        )
      }
    } catch (error) {
      this.logger.error(`[FcmViewModel] Failed to fetch server JWK: ${error}`)
    }
  }

  // A newer background capture, if one arrived meanwhile, replaces this one
  private requeueBackgroundChallenge(data: QueuedChallenge) {
    if (!this.pendingChallenges.some((queued) => queued.capturedInBackground)) {
      this.pendingChallenges.push(data)
    }
  }

  /**
   * Takes the login requests iOS still shows in Notification Centre, then processes the challenges held
   * until the API client was ready or the app was active.
   */
  public async processPendingChallenges(): Promise<void> {
    if (this.mode === Mode.BCSC) {
      await this.fcmService.readDeliveredNotifications()
    }

    await this.drainPendingChallenges()
  }

  private async drainPendingChallenges(): Promise<void> {
    if (this.pendingChallenges.length === 0) {
      return
    }

    this.logger.info(`[FcmViewModel] Processing ${this.pendingChallenges.length} pending challenge(s)`)

    const challengesToProcess = [...this.pendingChallenges]
    this.pendingChallenges = []

    for (const challenge of challengesToProcess) {
      await this.handleChallengeRequest(challenge)
    }
  }
}
