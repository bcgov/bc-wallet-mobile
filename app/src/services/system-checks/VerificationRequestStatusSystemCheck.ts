import { VerificationStatusResponseData } from '@/bcsc-theme/api/hooks/useEvidenceApi'
import { interpretVerificationStatus, UNKNOWN_VERIFICATION_STATUS } from '@/bcsc-theme/utils/verification-status'
import { isVerifiedByTokenExchange } from '@/bcsc-theme/utils/verification-token-exchange'
import { VerificationRequestStatus } from '@/constants'
import { SystemCheckStrategy, SystemCheckUtils } from './system-checks'

/**
 * Checks the status of a pending verification request and updates the store.
 *
 * Intended to run on main stack mount and on app foreground. The push notification
 * path (useVerificationResponseListener) writes to the same store field so both
 * paths stay consistent.
 *
 * Only runs when a verificationRequestId is present and the user is not yet verified.
 */
export class VerificationRequestStatusSystemCheck implements SystemCheckStrategy {
  private readonly getVerificationRequestStatus: () => Promise<VerificationStatusResponseData>
  private readonly checkDeviceCodeStatus: () => Promise<unknown>
  private readonly recordVerificationRequestStatus: (status: VerificationRequestStatus, statusMessage?: string) => void
  private readonly utils: SystemCheckUtils
  private status: VerificationRequestStatus | null = null
  private statusMessage: string | undefined = undefined

  constructor(
    getVerificationRequestStatus: () => Promise<VerificationStatusResponseData>,
    checkDeviceCodeStatus: () => Promise<unknown>,
    recordVerificationRequestStatus: (status: VerificationRequestStatus, statusMessage?: string) => void,
    utils: SystemCheckUtils
  ) {
    this.getVerificationRequestStatus = getVerificationRequestStatus
    this.checkDeviceCodeStatus = checkDeviceCodeStatus
    this.recordVerificationRequestStatus = recordVerificationRequestStatus
    this.utils = utils
  }

  async runCheck(): Promise<boolean> {
    const { status: rawStatus, status_message } = await this.getVerificationRequestStatus()
    const status = interpretVerificationStatus(rawStatus)

    if (status === UNKNOWN_VERIFICATION_STATUS) {
      this.utils.logger.warn(
        `[VerificationRequestStatusSystemCheck] Unrecognised verification status '${rawStatus}'; asking the token endpoint`
      )
      if (!(await isVerifiedByTokenExchange(this.checkDeviceCodeStatus))) {
        return false
      }
      return true
    }

    if (status === VerificationRequestStatus.PENDING || status === VerificationRequestStatus.CANCELLED) {
      this.status = status
      this.statusMessage = status_message
      return false
    }

    // 'verified' — mirror the push notification (useVerificationResponseListener)
    await this.checkDeviceCodeStatus()
    return true
  }

  onFail() {
    // No recognised status was captured, so keep whatever the store already holds
    if (this.status === null) {
      return
    }

    this.recordVerificationRequestStatus(this.status, this.statusMessage)
  }

  onSuccess() {
    // Setting status to 'verified' surfaces the VerifiedNotification banner on Home screen
    this.recordVerificationRequestStatus(VerificationRequestStatus.VERIFIED)
  }
}
