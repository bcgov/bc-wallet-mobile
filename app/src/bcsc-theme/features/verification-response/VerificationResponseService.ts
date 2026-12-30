import { AbstractBifoldLogger } from '@bifold/core'
import { VerificationResponseEventType, VerificationResponseListener } from './types'

/**
 * Central service for handling verification approval push notifications.
 * Manages buffering of pending approvals and event emission. Its listeners record the outcome; none navigates.
 *
 * This follows the same pattern as PairingService for consistency.
 *
 * Supports one type of verification event:
 * - request_reviewed: Send-video reviewed (need to check status first)
 *
 */
export class VerificationResponseService {
  private readonly listeners = new Set<VerificationResponseListener>()

  /**
   * Stores at most one pending approval event when no listeners are registered.
   *
   * NOTE: This is intentionally a single value, not a queue. If multiple verification
   * approval notifications arrive while there are no listeners (e.g., during cold start),
   * each new event overwrites the previous one and only the most recent pending approval
   * will be processed by `processPendingApproval()`.
   */
  private pendingApproval: VerificationResponseEventType | null = null

  constructor(private readonly logger: AbstractBifoldLogger) {}

  public onVerificationResponse(listener: VerificationResponseListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public get hasPendingApproval(): boolean {
    return this.pendingApproval !== null
  }

  /**
   * Process any pending approval by emitting it to the listeners.
   * Used once a listener has registered.
   * @returns the event type if there was a pending approval to process, null otherwise
   */
  public processPendingApproval(): VerificationResponseEventType | null {
    if (this.pendingApproval) {
      this.logger.info(`[VerificationResponseService] Processing pending approval: ${this.pendingApproval}`)
      const eventType = this.pendingApproval
      this.pendingApproval = null
      this.emitResponse(eventType)
      return eventType
    }
    return null
  }

  /**
   * Handle a verification request reviewed notification (send-video).
   * The notification indicates the video was reviewed, but we need to check status to know if approved.
   * If listeners are registered, emits the event immediately.
   * Otherwise, buffers the request as pending for when a listener is added.
   *
   * @returns true if the event was emitted immediately, false if buffered
   */
  public handleRequestReviewed(): boolean {
    this.logger.info('[VerificationResponseService] Verification request reviewed (send-video)')

    if (this.listeners.size > 0) {
      this.logger.info('[VerificationResponseService] Emitting request_reviewed event')
      this.emitResponse('request_reviewed')
      return true
    } else {
      this.logger.info('[VerificationResponseService] Buffering request_reviewed (no listeners)')
      this.pendingApproval = 'request_reviewed'
      return false
    }
  }

  private emitResponse(eventType: VerificationResponseEventType) {
    this.listeners.forEach((listener) => listener({ eventType }))
  }
}
