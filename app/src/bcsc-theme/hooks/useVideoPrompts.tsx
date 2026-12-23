import useApi from '@/bcsc-theme/api/hooks/useApi'
import { VerificationResponseData } from '@/bcsc-theme/api/hooks/useEvidenceApi'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { AppError, isAppError, isAxiosAppError, isHandledAppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { TOKENS, useServices } from '@bifold/core'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Issues the verification prompt set for a single recording attempt.
 *
 * IAS rotates the prompts — and the request sha256 they are bound to — on every GET /prompts. That
 * rotation is the point of the control: a video is only accepted against the challenge set the server
 * issued for it, so every path that starts a new recording has to ask for a fresh set. Reusing the
 * cached set across retakes lets one performance answer a challenge indefinitely.
 *
 * Refresh only ever runs BEFORE a recording, never after one. Refreshing once a video exists swaps the
 * sha out from under it and finalize fails with "invalid sha256" — which is why `useEvidenceUploadModel`
 * recovers from a missing sha by clearing state and bouncing the user out rather than refetching.
 */

/**
 * The refresh in flight, shared across every instance of this hook.
 *
 * Each screen calls `useVideoPrompts()` separately, so per-instance state cannot serialize refreshes:
 * two gateways refreshing at once would each rotate the server's set, and their store writes would
 * race — landing the sha from one response beside the prompts from another. Every caller wants the same
 * thing, a fresh set in the store, so a second call joins the first rather than starting a rotation.
 * A verification reset empties the slot, so the next call can't join a discarded request.
 */
let inFlightRefresh: Promise<PromptsResult> | null = null

// Bumped on every reset; a refresh started under an older value drops its result. Module-level because
// the screen that started the refresh is gone by then.
let requestGeneration = 0

/**
 * Call when the registration is replaced or removed: in-flight results are dropped and the next refresh
 * opens its own request. The stored id is left alone, so a cancel can still use it.
 */
export const discardInFlightVerificationRequests = (): void => {
  requestGeneration += 1
  inFlightRefresh = null
}

/** IAS returns 500 for a verification id it has already deleted server-side. */
const DELETED_VERIFICATION_REQUEST_STATUS = 500

const SESSION_EXPIRED_STATUS = 401

// On these evidence calls a handled 401 means `verificationSessionExpiredErrorPolicy` ran,
// though not necessarily that its screen opened.
const isSessionExpired = (error: unknown): boolean =>
  isHandledAppError(error) && isAxiosAppError(error, SESSION_EXPIRED_STATUS)

/** `recreate` is the create that replaces an id the server rejected with a 500. */
type PromptsRequest = 'create' | 'refresh' | 'recreate'

/**
 * On failure, `error` is the 2412 to report, carrying the real cause so reports name it. `discarded`:
 * a reset landed mid-request or the session expired screen is taking over, and the caller must do
 * nothing, not even alert.
 */
export type PromptsResult =
  | { ready: true; discarded?: never }
  | { ready: false; error: AppError; discarded?: never }
  | { ready: false; discarded: true }

const DISCARDED: PromptsResult = { ready: false, discarded: true }
const DISCARDED_LOG = '[useVideoPrompts] Verification request discarded: verification was reset while it was in flight'

const joinOrStartRefresh = (start: () => Promise<PromptsResult>): Promise<PromptsResult> => {
  if (inFlightRefresh) {
    return inFlightRefresh
  }

  const started: Promise<PromptsResult> = start().finally(() => {
    // A refresh that settles after a reset must not clear the one that replaced it
    if (inFlightRefresh === started) {
      inFlightRefresh = null
    }
  })
  inFlightRefresh = started

  return started
}

const promptsMissingError = (cause: unknown, request: PromptsRequest): AppError => {
  const { http_route, http_method, http_status } = isAppError(cause) ? cause.context : {}

  return AppError.fromErrorDefinition(ErrorRegistry.VIDEO_PROMPTS_MISSING, {
    cause,
    context: { prompts_request: request, http_route, http_method, http_status },
  })
}

/**
 * Describes the shape of an unusable `prompts` value for the 2412 report, never its contents. Stands
 * alone rather than assuming why the caller rejected it.
 */
const describePrompts = (prompts: unknown): string => {
  if (Array.isArray(prompts)) {
    return prompts.length === 0 ? 'an empty array' : `an array of ${prompts.length}`
  }

  if (prompts === null) {
    return 'null'
  }

  return typeof prompts
}

const useVideoPrompts = () => {
  const { updateVideoPrompts } = useVerificationMedia()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { evidence } = useApi()
  const { verificationRequestId, updateVerificationRequest } = useVerificationRequest()
  const [isRefreshingPrompts, setIsRefreshingPrompts] = useState(false)

  // Read through a ref so `refreshPrompts` keeps a stable identity: callers drive it from focus effects,
  // and an identity that changed when the id landed would re-arm the effect and fetch a second time.
  const verificationRequestIdRef = useRef(verificationRequestId)
  useEffect(() => {
    verificationRequestIdRef.current = verificationRequestId
  }, [verificationRequestId])

  /**
   * Commits a response, or reports that it is unusable.
   *
   * A usable response lands its sha and prompts together — a video recorded against these prompts can
   * only be finalized with the sha they arrived with, so storing one without the other strands the flow.
   */
  const _storeVerificationRequest = useCallback(
    async (
      verificationRequest: VerificationResponseData,
      request: PromptsRequest,
      superseded: () => boolean
    ): Promise<PromptsResult> => {
      // Checked before the write, which dispatches the id and sha into the store
      if (superseded()) {
        logger.info(DISCARDED_LOG)
        return DISCARDED
      }

      const { prompts } = verificationRequest
      const usable = Array.isArray(prompts) && prompts.length > 0

      await updateVerificationRequest(verificationRequest.id, usable ? verificationRequest.sha256 : null)

      // A reset during the write can't undo the id and sha already dispatched, but the prompts must not land
      if (superseded()) {
        logger.info(DISCARDED_LOG)
        return DISCARDED
      }

      if (!usable) {
        // The previous prompts stay in the store deliberately. TakeVideoScreen is still mounted underneath
        // on the retake paths, and takes an empty set as its cue to report the problem and step back, on
        // top of the report made here. Callers block the attempt instead.
        logger.error('[useVideoPrompts] Server returned no usable prompt set')
        const cause = new Error(`Server returned no usable prompts (prompts was ${describePrompts(prompts)})`)
        return { ready: false, error: promptsMissingError(cause, request) }
      }

      updateVideoPrompts(prompts)
      return { ready: true }
    },
    [logger, updateVerificationRequest, updateVideoPrompts]
  )

  const _refresh = useCallback(async (): Promise<PromptsResult> => {
    const requestId = verificationRequestIdRef.current
    let request: PromptsRequest = requestId ? 'refresh' : 'create'
    const generation = requestGeneration
    const superseded = () => generation !== requestGeneration

    try {
      let verificationRequest: VerificationResponseData

      if (requestId) {
        try {
          verificationRequest = await evidence.getVerificationRequestPrompts(requestId)
        } catch (error) {
          // Only a 500 means the id is gone (TTL expired, agent cancelled) and worth replacing. A
          // timeout, a 401 or a transient 502 leaves it perfectly usable, and creating a fresh request
          // for those orphans the live one and spends rate-limit budget the server enforces.
          // Rethrown after a reset too, so no replacement request opens under the new setup
          if (superseded() || !isAxiosAppError(error, DELETED_VERIFICATION_REQUEST_STATUS)) {
            throw error
          }

          logger.warn('[useVideoPrompts] Stored verification id was rejected by the server; creating a fresh request')
          request = 'recreate'
          verificationRequest = await evidence.createVerificationRequest()
        }
      } else {
        // NOTE: Making this request too many times will be rate limited by the server.
        verificationRequest = await evidence.createVerificationRequest()
      }

      return await _storeVerificationRequest(verificationRequest, request, superseded)
    } catch (error) {
      // A request that fails because its registration was deleted must not raise a 2412 over the new setup
      if (superseded()) {
        logger.info(DISCARDED_LOG)
        return DISCARDED
      }

      if (isSessionExpired(error)) {
        logger.info('[useVideoPrompts] Verification session expired; leaving it to the session expired screen', {
          request,
        })
        return DISCARDED
      }

      logger.error('[useVideoPrompts] Failed to refresh verification prompts', error as Error)
      return { ready: false, error: promptsMissingError(error, request) }
    }
  }, [_storeVerificationRequest, evidence, logger])

  /**
   * Fetches a fresh prompt set for the next recording. Call this from every gateway into TakeVideo.
   *
   * @returns Whether a usable prompt set is now in the store. When not ready the
   * caller must not start a recording — the previous prompts are still cached and would replay a stale
   * challenge — and should report the returned error, unless the result is `discarded`: then the
   * verification was reset mid-request or the session expired screen is taking over, and the caller
   * stops and shows nothing.
   */
  const refreshPrompts = useCallback(async (): Promise<PromptsResult> => {
    const refresh = joinOrStartRefresh(_refresh)
    setIsRefreshingPrompts(true)
    try {
      return await refresh
    } finally {
      setIsRefreshingPrompts(false)
    }
  }, [_refresh])

  /**
   * Opens a verification request if one isn't already open, without rotating an existing one.
   *
   * Entering the flow shouldn't burn a prompt set — the user still has the photo steps ahead of them,
   * and VideoInstructions refreshes immediately before recording. An id that is already open is taken
   * at face value rather than probed: it is persisted while its sha is not, so every resumed journey
   * would pay a rotation here. The cost is that a dead id or an unreachable backend surfaces at
   * VideoInstructions, after the photo steps, rather than on this press; `refreshPrompts` recovers
   * from both there.
   *
   * @returns Whether the flow can proceed, with the error to report if not.
   */
  const ensureVerificationRequest = useCallback(async (): Promise<PromptsResult> => {
    if (verificationRequestId) {
      return { ready: true }
    }

    // refreshPrompts creates a request when no id is stored, which is exactly this call.
    return await refreshPrompts()
  }, [refreshPrompts, verificationRequestId])

  return { refreshPrompts, ensureVerificationRequest, isRefreshingPrompts }
}

export default useVideoPrompts
