import { JWK } from '@/bcsc-theme/types/jwk'
import type { UploadLogContext } from '@/bcsc-theme/utils/media-format'
import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import { createRefreshTokenRequestBody } from '@/bcsc-theme/utils/token-request-bodies'
import { BCSC_API_TIMEOUT_MS, FIVE_MINUTES_IN_SECONDS, JWK_CACHE_TTL_MS } from '@/constants'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { BCSCEventTypes } from '@/events/eventTypes'
import { RemoteLogger } from '@bifold/remote-logs'
import { getUserAgentString } from '@utils/user-agent'
import axios, { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig } from 'axios'
import merge from 'lodash.merge'
import { AppState, DeviceEventEmitter } from 'react-native'
import { getTokenWithDiagnostics, TokenType } from 'react-native-bcsc-core'
import {
  formatAxiosErrorForLogger as formatIASAxiosErrorForLogger,
  formatIasAxiosResponseError,
  formatNetworkAxiosError,
  getAppErrorFromAxiosError,
  isTransientRequestError,
  normalizeAxiosTimeoutError,
  redactUrl,
} from '../utils/axios-error-utils'
import { withBackgroundTime } from '../utils/background-time'
import { retryAsync } from '../utils/retry'
import { isTokenExpired } from '../utils/token-expiry'
import { AxiosAppError, ErrorMatcherContext } from './clientErrorPolicies'
import { TokenResponse } from './hooks/useTokenApi'
import { withAccount } from './hooks/withAccountGuard'
import { loadPersistedJwk, persistJwk } from './jwk-cache'

// Bounded retry for the JWKS fetch: 3 attempts total, with a delay of 500ms between
// attempts. Only transient errors (network / 5xx) are retried —
// see isTransientRequestError. Deliberately small and bounded: this is a background warm-up
// and an inline verification-path call, not a user-facing loading state.
const JWK_FETCH_MAX_ATTEMPTS = 3
const JWK_FETCH_RETRY_DELAY_MS = 500
// Per-attempt timeout for the JWKS fetch. Timeouts are retried, so we keep this shorter than the normal 90s timeout
const JWK_FETCH_TIMEOUT_MS = 15 * 1000

// Longest a token request waits for the clock check, so a slow status call can't hold up unlock
export const CLOCK_CHECK_MAX_WAIT_MS = 2 * 1000

// The retryable JWKS failure shapes (see isTransientRequestError): 0 for a network error or timeout (no HTTP
// response — see the response interceptor's `error.response?.status ?? 0`), and the full 5xx range.
// Passed as suppressStatusCodeLogs on the JWKS request so the interceptor's own log line + analytics
// tracking (see getAppErrorFromAxiosError) don't fire on every retry attempt — fetchJwkWithRetry logs
// a warn per retry and a single error on total exhaustion, so a transient outage isn't amplified 3x
// across dashboards. A deterministic 4xx is a single, non-retried attempt and is left to log/track
// normally, since it may indicate a real configuration problem worth surfacing distinctly.
const JWK_FETCH_RETRYABLE_STATUS_CODES = [0, ...Array.from({ length: 100 }, (_, index) => 500 + index)]

// IAS rejects a client assertion stamped five minutes or more off its own clock
const MAX_CLOCK_SKEW_MS = FIVE_MINUTES_IN_SECONDS * 1000

type JWKResponseData = {
  keys: JWK[]
}

// Extend AxiosRequestConfig to include skipBearerAuth
declare module 'axios' {
  export interface AxiosRequestConfig {
    skipBearerAuth?: boolean
    // Internal: marks a request to skip the onError callback, so the caller can handle it themselves
    skipOnErrorHandler?: boolean
    // Note: Useful for endpoints that return expected error codes
    suppressStatusCodeLogs?: number[]
    // Internal: marks a request already retried once after a 401, to prevent refresh/retry loops
    _retriedAfter401?: boolean
    // Evidence-upload media fields; getAppErrorFromAxiosError copies them into AppError.context.
    uploadLogContext?: UploadLogContext
    // Internal: epoch ms when the request was started, used to log elapsed time on failure
    _requestStartedAt?: number
    // Opt-in for a GET that behaves like a submit on the server; non-GET methods always hold iOS background time
    holdBackgroundTime?: boolean
  }
}

type BCSCClientOnErrorCallback = (appError: AxiosAppError, context: ErrorMatcherContext) => void

interface BCSCConfig {
  pairDeviceWithQRCodeSupported: boolean
  maximumAccountsPerDevice: number
  allowedIdentificationProcesses: string[]
  credentialFlowsSupported: string
  multipleAccountsSupported: boolean
  attestationTimeToLive: number
}

export interface BCSCEndpoints {
  attestation: string
  issuer: string
  authorization: string
  userInfo: string
  deviceAuthorization: string
  jwksURI: string
  registration: string
  clientMetadata: string
  savedServices: string
  token: string
  credential: string
  evidence: string
  video: string
  cardTap: string
  barcodes: string
  accountDevices: string
  account: string
}

/**
 * The outcome of a JWK fetch. On failure, `error` is the reason: the last network attempt's error, or
 * a "no keys" error when the JWKS endpoint returned an empty key set.
 */
export type JwkFetchResult = { jwk: JWK; error?: undefined } | { jwk: null; error: unknown }

const createFallbackConfig = (): BCSCConfig => ({
  pairDeviceWithQRCodeSupported: true,
  maximumAccountsPerDevice: 0,
  allowedIdentificationProcesses: [
    'IDIM L3 Remote BCSC Photo Identity Verification',
    'IDIM L3 Remote BCSC Non-Photo Identity Verification',
    'IDIM L3 Remote Non-BCSC Identity Verification',
  ],
  credentialFlowsSupported: 'default_web_flow, bcwallet_initiated, bcsc_initiated',
  multipleAccountsSupported: false,
  attestationTimeToLive: 60,
})

const createFallbackEndpoints = (baseURL: string): BCSCEndpoints => ({
  attestation: `${baseURL}/device/attestations`,
  issuer: `${baseURL}/device/`,
  authorization: `${baseURL}/device/authorize`,
  userInfo: `${baseURL}/device/userinfo`,
  deviceAuthorization: `${baseURL}/device/devicecode`,
  jwksURI: `${baseURL}/device/jwk`,
  registration: `${baseURL}/device/register`,
  clientMetadata: `${baseURL}/device/clients/metadata`,
  savedServices: `${baseURL}/device/services`,
  token: `${baseURL}/device/token`,
  credential: `${baseURL}/credentials/v1/person`,
  evidence: `${baseURL}/evidence`,
  video: `${baseURL}/video`,
  cardTap: `${baseURL}/cardtap`,
  barcodes: `${baseURL}/device/barcodes`,
  accountDevices: `${baseURL}/account/embedded/devices`,
  account: `${baseURL}/account`,
})

// Only bearer requests (skipBearerAuth is excluded so the refresh call itself can't loop) and only once.
const isRetryable401 = (
  status: number | undefined,
  config: InternalAxiosRequestConfig | undefined
): config is InternalAxiosRequestConfig =>
  status === 401 && config !== undefined && !config.skipBearerAuth && !config._retriedAfter401

class BCSCApiClient {
  readonly client: AxiosInstance
  readonly logger: RemoteLogger
  endpoints: BCSCEndpoints
  config: BCSCConfig
  baseURL: string
  tokens?: TokenResponse // this token will be used to interact and access data from IAS servers
  tokensPromise: Promise<TokenResponse> | null // to prevent multiple simultaneous token fetches
  onError?: BCSCClientOnErrorCallback
  private cachedJwk: JWK | null = null // in-memory JWK cache, invalidated when baseURL changes
  private cachedJwkBaseUrl: string | null = null
  private cachedJwkFetchedAt: number | null = null // epoch ms, compared against JWK_CACHE_TTL_MS
  private jwkFetchPromise: Promise<JwkFetchResult> | null = null // single-flight in-progress JWK fetch
  private jwkFetchPromiseBaseUrl: string | null = null // baseURL the in-flight fetch was started for
  private clockSkewMs: number | null = null // server minus device time from the last status check, null when unknown
  private clockCheck?: () => Promise<unknown> // the status fetch that takes a new reading

  constructor(baseURL: string, logger: RemoteLogger) {
    this.baseURL = baseURL
    this.logger = logger
    this.client = axios.create({
      timeout: BCSC_API_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': getUserAgentString(),
      },
    })

    if (this.baseURL) {
      this.logger.info(`[BCSCApiClient] initialized with URL: ${this.baseURL}`)
    } else {
      this.logger.error('[BCSCApiClient] initialized with empty URL.')
    }

    this.tokensPromise = null

    this.config = createFallbackConfig()
    this.endpoints = createFallbackEndpoints(baseURL)

    this.client.interceptors.request.use(this.handleRequest.bind(this))
    this.client.interceptors.response.use(undefined, this.handleResponseError.bind(this))
  }

  setErrorHandler(callback: BCSCClientOnErrorCallback) {
    this.onError = callback
  }

  /** Drops the in-memory tokens. A refresh still running belongs to them, so its result is not kept either. */
  clearTokens() {
    this.tokens = undefined
    this.tokensPromise = null
  }

  /**
   * Records the server's time from a status check against the device clock. Undefined forgets the
   * reading (a failed check, or the app left the foreground).
   */
  recordServerTime(serverTime?: Date) {
    this.clockSkewMs = serverTime ? serverTime.getTime() - Date.now() : null
  }

  /** Registers the status fetch that takes a reading; a token request runs it first when there is none. */
  setClockCheck(clockCheck?: () => Promise<unknown>) {
    this.clockCheck = clockCheck
  }

  /** Server minus device time in seconds from the last status check; null when unknown. */
  get clockSkewSeconds(): number | null {
    return this.clockSkewMs === null ? null : Math.round(this.clockSkewMs / 1000)
  }

  /** Whether the last status check found the device clock too far off for IAS to accept its assertions. */
  get isClockSkewed(): boolean {
    return this.clockSkewMs !== null && Math.abs(this.clockSkewMs) >= MAX_CLOCK_SKEW_MS
  }

  async fetchEndpointsAndConfig() {
    const response = await this.get<any>(`${this.baseURL}/device/.well-known/openid-configuration`, {
      skipBearerAuth: true,
    })

    this.config = merge(this.config, {
      pairDeviceWithQRCodeSupported: response.data['pair_device_with_qrcode_supported'],
      maximumAccountsPerDevice: response.data['maximum_accounts_per_device'],
      allowedIdentificationProcesses: response.data['allowed_identification_processes'],
      credentialFlowsSupported: response.data['credential_flows_supported'],
      multipleAccountsSupported: response.data['multiple_accounts_supported'],
      attestationTimeToLive: response.data['attestation_time_to_live'],
    })

    // Use values from response, otherwise fallback to existing endpoints
    this.endpoints = merge(this.endpoints, {
      attestation: response.data['attestation_endpoint'],
      issuer: response.data['issuer'],
      authorization: response.data['authorization_endpoint'],
      userInfo: response.data['userinfo_endpoint'],
      deviceAuthorization: response.data['device_authorization_endpoint'],
      jwksURI: response.data['jwks_uri'],
      registration: response.data['registration_endpoint'],
      clientMetadata: response.data['client_metadata_endpoint'],
      savedServices: response.data['saved_services_endpoint'],
      token: response.data['token_endpoint'],
      credential: response.data['credential_endpoint'],
      evidence: response.data['evidence_endpoint'],
      video: response.data['video_call_endpoint'],
      cardTap: response.data['cardtap_endpoint'],
      barcodes: response.data['barcodes_endpoint'],
      accountDevices: response.data['account_devices_endpoint'],
      account: response.data['account_endpoint'],
    })
  }

  private async ensureValidTokens(): Promise<TokenResponse> {
    return withAccount(async () => {
      if (this.tokensPromise) {
        return this.tokensPromise
      }

      // Rebuild the in-memory cache from secure storage if it's empty (e.g. the
      // startup hydration refresh failed transiently or ran before the client
      // was ready). Throws TOKEN_NULL only when no refresh token is recoverable.
      const tokens = this.tokens ?? (await this.recoverTokens())

      if (isTokenExpired(tokens.refresh_token)) {
        // Refresh tokens expire with the device credential's 5-year lifetime (#4654); callers must route to renewal
        this.logger.error('[BCSCApiClient] Refresh token expired - fatal error detected')
        throw new Error('Refresh token expired')
      }

      if (!isTokenExpired(tokens.access_token)) {
        // access token is still valid, don't refresh
        return tokens
      }

      // access token is expired or about to expire, fetch new tokens using refresh token
      return this.getTokensForRefreshToken(tokens.refresh_token)
    })
  }

  /**
   * Forces a token refresh regardless of the local access-token expiry, then returns the new tokens.
   * Used to recover from a server-side 401 on an access token that still looked valid locally (revoked
   * token, or device clock skew). Concurrent callers share the in-flight refresh via `tokensPromise`.
   */
  private async forceRefreshTokens(): Promise<TokenResponse> {
    return withAccount(async () => {
      if (this.tokensPromise) {
        // share the in-flight refresh if one is already running
        return this.tokensPromise
      }

      if (!this.tokens) {
        this.logger.error('[BCSCApiClient] Cannot refresh after 401 - no tokens present')
        throw AppError.fromErrorDefinition(ErrorRegistry.TOKEN_NULL)
      }

      if (isTokenExpired(this.tokens.refresh_token)) {
        this.logger.error('[BCSCApiClient] Cannot refresh after 401 - refresh token expired')
        throw new Error('Refresh token expired')
      }

      return this.getTokensForRefreshToken(this.tokens.refresh_token)
    })
  }

  /**
   * Access token for requests that bypass the axios interceptors (WebView headers). Refreshes when the
   * cached token is missing or near expiry; `forceRefresh` mirrors the interceptor's 401 recovery.
   */
  async getAccessToken(options?: { forceRefresh?: boolean }): Promise<string> {
    const tokens = options?.forceRefresh ? await this.forceRefreshTokens() : await this.ensureValidTokens()
    return tokens.access_token
  }

  private async handleResponseError(_error: unknown): Promise<AxiosResponse> {
    // Pass through errors that are already AppErrors (e.g. from request interceptor)
    if (_error instanceof AppError) {
      throw _error
    }

    // Only handle AxiosErrors here; pass through all other error types unchanged
    if (!axios.isAxiosError(_error)) {
      throw _error
    }

    // 401 recovery: the server can reject a token that still looks valid locally (revoked, or device
    // clock skew), so refresh the tokens and retry the request once before surfacing the error.
    const originalConfig = _error.config
    if (isRetryable401(_error.response?.status, originalConfig)) {
      originalConfig._retriedAfter401 = true
      this.logger.info('[BCSCApiClient] Access token rejected (401); refreshing tokens and retrying once')
      // On refresh failure the error is already handled by its own interceptor pass and propagates;
      // on success the retry's own interceptor pass handles any further failure (no double-handling).
      await this.forceRefreshTokens()
      return this.client.request(originalConfig)
    }

    // 1. Format the error: reclassify Android client timeouts first (so they never reach TLS classification),
    // then add the IAS error body, or the native reason the request died with when there is no response
    const error = formatNetworkAxiosError(formatIasAxiosResponseError(normalizeAxiosTimeoutError(_error)))

    // 2. Convert the axios error into an AppError
    const appError = getAppErrorFromAxiosError(error)

    // 3. Log if the status code is not in the suppress list
    this.logResponseError(error, appError)

    // 4. Invoke onError callback if provided which marks as handled
    this.notifyOnError(error, appError)

    throw appError
  }

  private logResponseError(error: AxiosError, appError: AppError) {
    const suppressStatusCodeLogs = error.config?.suppressStatusCodeLogs ?? []
    const statusCode = error.response?.status ?? 0

    if (suppressStatusCodeLogs.includes(statusCode)) {
      return
    }

    const simpleAppError = appError.toJSON()
    const { message, ...details } = simpleAppError
    this.logger.error(`[BCSCApiClient] ${message}`, {
      ...details,
      cause: formatIASAxiosErrorForLogger({ error: error, suppressStackTrace: true }),
    })
  }

  private notifyOnError(error: AxiosError, appError: AppError) {
    if (error.config?.skipOnErrorHandler === true) {
      return
    }

    try {
      this.onError?.(appError as AxiosAppError, {
        endpoint: String(error.config?.url),
        statusCode: error.response?.status ?? 0,
        apiEndpoints: this.endpoints,
      })
    } catch (handlerError) {
      this.logger.error('[BCSCApiClient] Error handler threw', handlerError as Error)
    }
  }

  private async handleRequest(config: InternalAxiosRequestConfig): Promise<InternalAxiosRequestConfig> {
    this.logger.info(`[${config.method?.toUpperCase()}] ${redactUrl(config.url)}`)

    // Every token request carries an assertion stamped by the device clock, which IAS rejects while it is off
    if (config.url === this.endpoints.token) {
      await this.refuseWhileClockSkewed(config)
    }

    // skip bearer auth if skipBearerAuth is set in the config
    if (!config.skipBearerAuth) {
      const tokens = await this.ensureValidTokens()
      config.headers.set('Authorization', `Bearer ${tokens.access_token}`)
    }

    // Stamped after token refresh so the logged time only covers the API call
    config._requestStartedAt = Date.now()

    return config
  }

  /** Throws for a token request while the device clock is off, taking a reading first when there is none. */
  private async refuseWhileClockSkewed(config: InternalAxiosRequestConfig): Promise<void> {
    // Startup, or back from the background: the request waits for the check; a failed or slow check lets it
    // go, and IAS rejects the assertion if the clock is off
    if (this.clockSkewMs === null) {
      await this.waitForClockCheck()
    }

    if (!this.isClockSkewed) {
      return
    }

    const skewSeconds = this.clockSkewSeconds ?? 0
    const direction = skewSeconds > 0 ? 'behind' : 'ahead of'
    // Goes through the response interceptor like any failed request; no body, as it holds the refresh token
    throw new AxiosError(
      `Token request not sent: device clock is ${Math.abs(skewSeconds)}s ${direction} the server`,
      AppEventCode.CLOCK_SKEW_ERROR,
      { ...config, data: undefined }
    )
  }

  /** Runs the clock check, for at most {@link CLOCK_CHECK_MAX_WAIT_MS}. A slower one still records its reading. */
  private async waitForClockCheck(): Promise<void> {
    if (!this.clockCheck) {
      return
    }

    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<void>((resolve) => {
      timeoutId = setTimeout(() => {
        this.logger.warn('[BCSCApiClient] Clock check is slow; sending the token request without a reading')
        resolve()
      }, CLOCK_CHECK_MAX_WAIT_MS)
    })

    try {
      await Promise.race([this.clockCheck().catch(() => undefined), timedOut])
    } finally {
      clearTimeout(timeoutId)
    }
  }

  private fetchTokens(refreshToken: string): Promise<TokenResponse> {
    return withAccount(async (account) => {
      const tokenBody = await createRefreshTokenRequestBody({
        issuer: account.issuer,
        clientId: account.clientID,
        refreshToken,
      }).catch((error) => throwNativeBcscError(error))

      const tokensResponse = await this.post<TokenResponse>(this.endpoints.token, tokenBody, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        skipBearerAuth: true,
      })

      return tokensResponse.data
    })
  }

  async getTokensForRefreshToken(refreshToken: string): Promise<TokenResponse> {
    if (this.tokensPromise) {
      return this.tokensPromise
    }

    // Set tokensPromise immediately to prevent concurrent callers from starting duplicate refreshes
    const refresh = this.fetchTokens(refreshToken)
    this.tokensPromise = refresh
    // False once clearTokens has run, even when a newer refresh has started since
    const isCurrent = () => this.tokensPromise === refresh

    try {
      const tokens = await refresh
      if (isCurrent()) {
        this.tokens = tokens
      }
      return tokens
    } finally {
      // Clear the promise cache regardless of success or failure
      if (isCurrent()) {
        this.tokensPromise = null
      }
    }
  }

  /**
   * Returns the in-memory token cache, rebuilding it from secure storage when it
   * is empty.
   *
   * The cache (`this.tokens`) is ephemeral and is normally populated at startup
   * by `hydrateSecureState`. That path can leave it empty without surfacing an
   * error — for example when the startup refresh fails on a flaky network, or
   * runs before the client finished configuring. In those cases a valid refresh
   * token still lives in secure storage, so we lazily rebuild the cache instead
   * of forcing the user to reinstall the app.
   *
   * @returns the populated tokens
   * @throws AppError TOKEN_NULL when the cache is empty and no refresh token
   *   exists in secure storage — the only genuinely unrecoverable case.
   * @throws Error 'Refresh token expired' when the stored refresh token's `exp` has passed (#4654) —
   *   a plain `Error`, not an `AppError`, so it passes the response interceptor and no alert policy fires.
   */
  async recoverTokens(): Promise<TokenResponse> {
    if (this.tokens) {
      return this.tokens
    }

    const { token: refreshToken, diagnostic } = await getTokenWithDiagnostics(TokenType.Refresh).catch((error) =>
      throwNativeBcscError(error)
    )
    const storedRefreshToken = refreshToken?.token
    if (!storedRefreshToken) {
      this.logger.error(
        `[BCSCApiClient] Token cache empty and no refresh token in secure storage (appState=${AppState.currentState} nativeDiagnostic=${diagnostic ?? 'none'})`
      )
      throw AppError.fromErrorDefinition(ErrorRegistry.TOKEN_NULL, {
        cause: new Error(
          `Token cache empty and no stored refresh token to recover from (nativeDiagnostic=${diagnostic ?? 'none'})`
        ),
      })
    }

    if (isTokenExpired(storedRefreshToken)) {
      this.logger.error('[BCSCApiClient] Stored refresh token is expired; skipping refresh — account renewal required')
      throw new Error('Refresh token expired')
    }

    this.logger.warn('[BCSCApiClient] Token cache empty; rebuilding from stored refresh token')
    const tokens = await this.getTokensForRefreshToken(storedRefreshToken)

    // Tokens went from missing to available (e.g. connectivity returned after a
    // failed startup refresh) — notify listeners so data providers can reload
    // state that failed while tokens were unavailable.
    DeviceEventEmitter.emit(BCSCEventTypes.TOKENS_REFRESHED)

    return tokens
  }

  async get<T>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    const request = () => this.client.get<T>(url, config)
    return config?.holdBackgroundTime ? withBackgroundTime(this.logger, 'IAS GET', request) : request()
  }

  // Wrapped here, not in an interceptor, so the task spans the token refresh and the 401 retry, which
  // re-enters `this.client.request` and would otherwise take a second task.
  async post<T>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return withBackgroundTime(this.logger, 'IAS POST', () => this.client.post<T>(url, data, config))
  }

  async put<T>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return withBackgroundTime(this.logger, 'IAS PUT', () => this.client.put<T>(url, data, config))
  }

  async delete<T>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    return withBackgroundTime(this.logger, 'IAS DELETE', () => this.client.delete<T>(url, config))
  }

  /**
   * Single network attempt to fetch the first JWK from the server's JWKS endpoint.
   *
   * Returns `null` on a well-formed but empty/absent `keys` response (not an error — the server
   * genuinely has no key to offer, so retrying won't help); throws on a request failure so the
   * caller can decide whether that failure is retryable.
   *
   * `skipOnErrorHandler` keeps the global alert policy from firing on every retry attempt.
   * `suppressStatusCodeLogs` additionally silences the interceptor's own log line + analytics
   * tracking for the retryable failure shapes (network / 5xx, see JWK_FETCH_RETRYABLE_STATUS_CODES)
   * so a transient outage isn't amplified across the retry loop — fetchJwkWithRetry's own logging (a
   * warn per retry, one error on total exhaustion, one warn if a fallback is used) is the sole signal for
   * those. A deterministic 4xx is a single, non-retried attempt and still logs/tracks normally via
   * the interceptor, same as any other endpoint.
   */
  private async fetchJwkFromNetwork(): Promise<JWK | null> {
    const response = await this.get<JWKResponseData>(this.endpoints.jwksURI, {
      skipBearerAuth: true,
      skipOnErrorHandler: true,
      timeout: JWK_FETCH_TIMEOUT_MS,
      suppressStatusCodeLogs: JWK_FETCH_RETRYABLE_STATUS_CODES,
    })

    if (response.data.keys && response.data.keys.length > 0) {
      return response.data.keys[0]
    }

    return null
  }

  /**
   * Fetches the first JWK from the server's JWKS endpoint. Used both to verify server-signed JWS
   * (ID token, FCM login challenge) and to encrypt the quick login JWE.
   *
   * Resolution order:
   *
   * 1. In-memory cache hit (key is cached until environment is changed or key is expired `JWK_CACHE_TTL_MS`).
   *    An expired key triggers a refresh of the JWK.
   * 2. An in-flight fetch for the same baseURL (single-flight — see jwkFetchPromise below).
   *    Concurrent callers — e.g. BCSCApiClientContext's fire-and-forget warm-up landing alongside
   *    an early verification call at startup — join the same retry loop instead of each racing
   *    their own, which would otherwise multiply network requests (up to JWK_FETCH_MAX_ATTEMPTS per
   *    caller) during an outage.
   * 3. Network fetch, retried up to JWK_FETCH_MAX_ATTEMPTS times with a fixed delay — but only for
   *    transient errors (see isTransientRequestError); a deterministic failure or an empty key set
   *    goes straight to step 4.
   * 4. On network exhaustion/empty, the last-known-good persisted key (survives cold starts) — this
   *    is network-first: the fallback never hydrates the in-memory cache, so the next call retries
   *    the network rather than trusting a potentially-rotated key indefinitely. The in-flight
   *    promise is cleared as soon as it settles regardless of outcome, so a fallback result is only
   *    ever shared by callers that joined it while it was in flight — the next call always starts a
   *    fresh attempt.
   * 5. `null` — the caller fails closed (ERR_111).
   *
   * A successful network fetch is cached in-memory and persisted for future fallback use.
   *
   * TODO: This should probably not be in the client, move logic elsewhere.
   */
  async fetchJwk(): Promise<JWK | null> {
    return (await this.fetchJwkResult()).jwk
  }

  /**
   * Like {@link fetchJwk}, but includes the failure reason in the result. Never rejects; callers
   * joining an in-flight fetch receive the same result.
   */
  async fetchJwkResult(): Promise<JwkFetchResult> {
    if (
      this.cachedJwk &&
      this.cachedJwkBaseUrl === this.baseURL &&
      this.cachedJwkFetchedAt !== null &&
      Date.now() - this.cachedJwkFetchedAt < JWK_CACHE_TTL_MS
    ) {
      this.logger.info(
        `[BCSCApiClient] JWK served from in-memory cache (kid: ${this.cachedJwk.kid}, baseURL: ${this.baseURL})`
      )
      return { jwk: this.cachedJwk }
    }

    // Join an in-flight fetch for the same baseURL rather than starting a parallel retry loop. A
    // fetch in flight for a since-changed baseURL is never joined — mirrors the baseURL check the
    // in-memory cache above already uses.
    if (this.jwkFetchPromise && this.jwkFetchPromiseBaseUrl === this.baseURL) {
      // Distinct from the in-memory cache-hit log above — this caller isn't getting a cached key, it's
      // sharing an active network attempt that hasn't resolved yet.
      this.logger.info(`[BCSCApiClient] Joining in-flight JWK fetch (baseURL: ${this.baseURL})`)
      return this.jwkFetchPromise
    }

    const requestBaseUrl = this.baseURL
    this.jwkFetchPromiseBaseUrl = requestBaseUrl
    this.jwkFetchPromise = this.fetchJwkWithRetry(requestBaseUrl).finally(() => {
      // Only clear if this settled fetch is still the one being tracked for requestBaseUrl — guards
      // against a late-settling fetch for an old baseURL clobbering a newer in-flight fetch that
      // replaced it after a baseURL change.
      if (this.jwkFetchPromiseBaseUrl === requestBaseUrl) {
        this.jwkFetchPromise = null
        this.jwkFetchPromiseBaseUrl = null
      }
    })

    return this.jwkFetchPromise
  }

  /**
   * The retry loop + persisted fallback behind fetchJwkResult's cache/single-flight gate above. Always
   * resolves, never rejects — fetchJwkFromNetwork's thrown errors are caught here, and
   * persistJwk/loadPersistedJwk never throw — so the shared in-flight promise is always safe to await
   * or fire-and-forget.
   *
   * @param baseURL - The baseURL this fetch was started for (captured by fetchJwkResult at call time, not
   *   re-read from `this.baseURL`, so a baseURL change mid-flight can't misattribute the result).
   */
  private async fetchJwkWithRetry(baseURL: string): Promise<JwkFetchResult> {
    let jwk: JWK | null = null
    let lastError: unknown

    try {
      jwk = await retryAsync(() => this.fetchJwkFromNetwork(), {
        attempts: JWK_FETCH_MAX_ATTEMPTS,
        retryDelayMs: JWK_FETCH_RETRY_DELAY_MS,
        shouldRetry: isTransientRequestError,
        onRetry: ({ attempt, error }) => {
          const message = error instanceof Error ? error.message : String(error)
          this.logger.warn(`[BCSCApiClient] JWK fetch attempt ${attempt} failed, retrying: ${message}`)
        },
      })
      lastError = undefined
    } catch (error) {
      lastError = error
    }

    if (jwk) {
      this.cachedJwk = jwk
      this.cachedJwkBaseUrl = baseURL
      this.cachedJwkFetchedAt = Date.now()
      this.logger.info(`[BCSCApiClient] JWK fetched from network (kid: ${jwk.kid}, baseURL: ${baseURL})`)
      // Logs its own success/failure — see persistJwk in jwk-cache.ts.
      await persistJwk(baseURL, jwk, this.logger)
      return { jwk }
    }

    const requestFailed = lastError !== undefined

    if (requestFailed) {
      const lastErrorMessage = lastError instanceof Error ? lastError.message : String(lastError)
      this.logger.error(`Failed to fetch JWK: ${lastErrorMessage}`)
    } else {
      this.logger.warn('[BCSCApiClient] JWKS endpoint returned no keys')
    }

    const persistedJwk = await loadPersistedJwk(baseURL, this.logger)
    if (persistedJwk) {
      this.logger.warn('[BCSCApiClient] Live JWKS fetch failed; using persisted last-known-good JWK')
      return { jwk: persistedJwk }
    }

    // No network error means the endpoint answered with an empty key set
    return { jwk: null, error: requestFailed ? lastError : new Error('JWKS endpoint returned no keys') }
  }
}

export default BCSCApiClient
