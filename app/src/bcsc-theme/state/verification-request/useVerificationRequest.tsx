import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { saveAuthorizationRequestFields } from '@/bcsc-theme/services/authorization-request'
import { VerificationRequestStatus } from '@/constants'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectVerificationRequest, VerificationRequest } from './selectors'

/**
 * Single source of truth for reading and writing the current verification request.
 *
 * Changing the request ID clears the previous status, and a late pending status never replaces a decision.
 *
 * @returns The request fields and the writes that update them. The returned object only changes when a
 * request field does, so it is safe in effect and memo dependencies.
 */
export const useVerificationRequest = () => {
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  const {
    verificationRequestId,
    verificationRequestSha,
    verificationRequestStatus,
    verificationRequestStatusMessage,
    verificationOptions,
  } = selectVerificationRequest(store)

  const updateVerificationRequest = useCallback(
    async (requestId: string | undefined, requestSha: string | null) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_ID, payload: [requestId] })
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_SHA, payload: [requestSha] })

      try {
        await saveAuthorizationRequestFields({ backCheckVerificationId: requestId }, logger)
      } catch (error) {
        logger.warn(
          `[updateVerificationRequest] Failed to persist verification request id: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    },
    [dispatch, logger]
  )

  // Saved as one space-separated string, the format hydration reads back
  const updateVerificationOptions = useCallback(
    async (options: DeviceVerificationOption[]) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_OPTIONS, payload: [options] })
      await saveAuthorizationRequestFields({ verificationOptions: options.join(' ') }, logger)
    },
    [dispatch, logger]
  )

  const recordVerificationRequestStatus = useCallback(
    (status: VerificationRequestStatus, statusMessage?: string) => {
      dispatch({
        type: BCDispatchAction.VERIFICATION_STATUS_RECEIVED,
        payload: [{ status, status_message: statusMessage }],
      })
    },
    [dispatch]
  )

  const clearVerificationRequestStatus = useCallback(() => {
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS, payload: [undefined] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS_MESSAGE, payload: [undefined] })
  }, [dispatch])

  return useMemo(
    (): VerificationRequest & {
      /**
       * Saves the request ID and SHA. The store updates before the first await; the promise resolves once
       * the ID is saved to native storage, and a failed save is logged without rejecting. The SHA is never
       * saved. After a failed save the new values stay in memory until the next hydration restores the
       * saved ones.
       *
       * @param verificationRequestId - The new request ID, or `undefined` to clear it.
       * @param verificationRequestSha - The new request SHA, or `null` to clear it.
       */
      updateVerificationRequest: (
        verificationRequestId: string | undefined,
        verificationRequestSha: string | null
      ) => Promise<void>
      /**
       * Saves the verification options. The store updates before the first await; the promise rejects if
       * the native save fails, and the new options stay in memory until the next hydration restores the
       * saved ones.
       *
       * @param verificationOptions - The options the user can verify with.
       */
      updateVerificationOptions: (verificationOptions: DeviceVerificationOption[]) => Promise<void>
      /**
       * Records a status received from IAS. A pending status is ignored once a decision is held, and only a
       * cancelled status keeps its message.
       *
       * @param status - The status IAS reported.
       * @param statusMessage - The reason IAS gave, if any.
       */
      recordVerificationRequestStatus: typeof recordVerificationRequestStatus
      /**
       * Clears the status and its message, and keeps the request ID. Needed while no request ID is held;
       * setting an ID clears the status anyway.
       */
      clearVerificationRequestStatus: typeof clearVerificationRequestStatus
    } => ({
      verificationRequestId,
      verificationRequestSha,
      verificationRequestStatus,
      verificationRequestStatusMessage,
      verificationOptions,
      updateVerificationRequest,
      updateVerificationOptions,
      recordVerificationRequestStatus,
      clearVerificationRequestStatus,
    }),
    [
      verificationRequestId,
      verificationRequestSha,
      verificationRequestStatus,
      verificationRequestStatusMessage,
      verificationOptions,
      updateVerificationRequest,
      updateVerificationOptions,
      recordVerificationRequestStatus,
      clearVerificationRequestStatus,
    ]
  )
}
