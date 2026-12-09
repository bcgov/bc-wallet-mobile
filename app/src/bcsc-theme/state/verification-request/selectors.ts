import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationRequestStatus } from '@/constants'
import { BCState } from '@/store'

export interface VerificationRequest {
  verificationRequestId?: string
  verificationRequestSha?: string
  verificationRequestStatus?: VerificationRequestStatus
  verificationRequestStatusMessage?: string
  verificationOptions: readonly DeviceVerificationOption[]
}

// One shared identity, so a request with no stored options never looks changed to a memo or effect
const NO_VERIFICATION_OPTIONS: readonly DeviceVerificationOption[] = Object.freeze([])

/**
 * Selects the current verification request from the state.
 */
export const selectVerificationRequest = (state: BCState): VerificationRequest => {
  const { verificationRequestId, verificationRequestSha, verificationRequestStatus, verificationRequestStatusMessage } =
    state.bcscSecure

  return {
    verificationRequestId,
    verificationRequestSha,
    verificationRequestStatus,
    verificationRequestStatusMessage,
    verificationOptions: state.bcscSecure.verificationOptions ?? NO_VERIFICATION_OPTIONS,
  }
}
