/**
 * Type of verification event received from push notification.
 *
 * - 'request_reviewed': Send-video verification request was reviewed. (send-video/live call)
 *   The notification title is 'Verification Request Reviewed' but doesn't indicate approval/rejection.
 *   We need to check the verification status first before proceeding.
 */
export type VerificationResponseEventType = 'request_reviewed'

export type VerificationResponseEvent = {
  eventType: VerificationResponseEventType
}

export type VerificationResponseListener = (event: VerificationResponseEvent) => void
