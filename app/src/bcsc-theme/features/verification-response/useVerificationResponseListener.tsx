import useApi from '@/bcsc-theme/api/hooks/useApi'
import {
  useVerificationResponseService,
  VerificationResponseNavigationEvent,
} from '@/bcsc-theme/features/verification-response'
import { useEvidenceService } from '@/bcsc-theme/services/hooks/useEvidenceService'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { selectVerificationRequest } from '@/bcsc-theme/state/verification-request/selectors'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { interpretVerificationStatus } from '@/bcsc-theme/utils/verification-status'
import { isVerifiedByTokenExchange } from '@/bcsc-theme/utils/verification-token-exchange'
import { VerificationRequestStatus } from '@/constants'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useEffect, useRef } from 'react'

/**
 * Hook that listens for verification response push notifications and records the reviewed status in the
 * store. It does not navigate.
 *
 * This hook should be used in the VerifyStack navigator to handle the case where a user
 * receives a push notification indicating their verification has been reviewed.
 *
 * Handles verification response events:
 *
 * Request reviewed (send-video): The notification indicates the video was reviewed.
 *    - First checks verification status via API
 *    - If status is 'verified', fetches tokens via checkDeviceCodeStatus, then records verified
 *    - If status is 'cancelled', records it with the agent reason
 *    - If status is 'pending', records it (user should check manually)
 *    - If status is unrecognised, the token exchange decides whether it is verified
 *
 * Token fetching happens in this hook before verified is recorded. VerificationSuccessScreen handles
 * final account setup (marking verified, metadata cleanup, registration update).
 * This follows the same pattern as the "Check Status" button on PendingReviewScreen.
 */
export const useVerificationResponseListener = () => {
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const [store] = useStore<BCState>()
  const { deviceCode, userCode } = useDeviceCodes()
  const { verificationRequestId, recordVerificationRequestStatus } = useVerificationRequest()
  const { token } = useApi()
  const evidenceService = useEvidenceService()
  const verificationResponseService = useVerificationResponseService()
  // The handler outlives the render it was built in; this is how it sees a cancel that lands mid-fetch
  const latestStoreRef = useRef(store)
  latestStoreRef.current = store

  /**
   * Handle request reviewed (send-video verification or live call).
   * The notification indicates the video was reviewed, but we need to check the actual status.
   * This mirrors the "Check Status" button behavior on PendingReviewScreen.
   */
  const handleRequestReviewed = useCallback(async () => {
    logger.info('[useVerificationResponseListener] Request reviewed event received (send-video/live call)')

    try {
      if (!deviceCode || !userCode || !verificationRequestId) {
        logger.error(
          `[useVerificationResponseListener] Missing deviceCode ${deviceCode} or userCode ${userCode} or verificationRequestId ${verificationRequestId}`
        )
        return
      }

      // Check the verification request status (same as Check Status button)
      logger.info('[useVerificationResponseListener] Checking verification request status')
      const { status: rawStatus, status_message } =
        await evidenceService.getVerificationRequestStatus(verificationRequestId)
      logger.info(`[useVerificationResponseListener] Verification request status: ${rawStatus}`)
      const status = interpretVerificationStatus(rawStatus)

      // "Choose another way" deleted this request while the fetch was in flight; recording its status now
      // would show a notice for a request that no longer exists
      if (selectVerificationRequest(latestStoreRef.current).verificationRequestId !== verificationRequestId) {
        logger.info('[useVerificationResponseListener] Verification request was cancelled mid-check, dropping status')
        return
      }

      if (status === VerificationRequestStatus.VERIFIED) {
        await token.checkDeviceCodeStatus(deviceCode, userCode)
        recordVerificationRequestStatus(VerificationRequestStatus.VERIFIED)
        return
      }

      if (status === VerificationRequestStatus.CANCELLED) {
        recordVerificationRequestStatus(VerificationRequestStatus.CANCELLED, status_message)
        logger.info('[useVerificationResponseListener] Verification request cancelled, recorded status')
        return
      }

      if (status === VerificationRequestStatus.PENDING) {
        recordVerificationRequestStatus(VerificationRequestStatus.PENDING)
        logger.info(`[useVerificationResponseListener] Verification status is '${status}', not navigating`)
        return
      }

      logger.warn(
        `[useVerificationResponseListener] Unrecognised verification status '${rawStatus}'; asking the token endpoint`
      )
      const exchanged = await isVerifiedByTokenExchange(() => token.checkDeviceCodeStatus(deviceCode, userCode))
      if (
        exchanged &&
        selectVerificationRequest(latestStoreRef.current).verificationRequestId === verificationRequestId
      ) {
        recordVerificationRequestStatus(VerificationRequestStatus.VERIFIED)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error(`[useVerificationResponseListener] Failed to handle request reviewed: ${message}`)
    }
  }, [logger, deviceCode, userCode, verificationRequestId, evidenceService, token, recordVerificationRequestStatus])

  const handleNavigationEvent = useCallback(
    async (event: VerificationResponseNavigationEvent) => {
      if (event.eventType === 'request_reviewed') {
        await handleRequestReviewed()
      } else {
        logger.warn(`[useVerificationResponseListener] Unknown event type: ${event.eventType}`)
      }
    },
    [handleRequestReviewed, logger]
  )

  useEffect(() => {
    const unsubscribe = verificationResponseService.onNavigationRequest(handleNavigationEvent)

    // Process any pending approval that was buffered before this hook mounted
    // (e.g., cold-start from push notification)
    if (verificationResponseService.hasPendingApproval) {
      logger.info('[useVerificationResponseListener] Processing pending approval from cold-start')
      verificationResponseService.processPendingApproval()
    }

    return unsubscribe
  }, [verificationResponseService, handleNavigationEvent, logger])
}
