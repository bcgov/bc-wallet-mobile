import { BCState } from '@/store'
import { selectDeviceCodes } from '../device-codes/selectors'
import { selectVerificationRequest } from '../verification-request/selectors'
import { isCardInactive } from './card-inactive'
import { getVerificationRequestCheck, VerificationRequestCheck } from './verification-request-check'
import { getVerificationState, VerificationState } from './verification-state'

/** Reads the verification rule's inputs from the store. */
export const selectVerificationState = (state: BCState): VerificationState => {
  const { hasCredentialRecord, credentialDeactivated, inVerifyFlow, refreshToken } = state.bcscSecure
  const cardInactive = isCardInactive({
    recordDeactivated: credentialDeactivated,
    savedEvent: state.bcsc.credentialMetadata?.bcscEvent,
    savedReason: state.bcsc.credentialMetadata?.bcscReason,
    hasRegistration: hasCredentialRecord || Boolean(refreshToken),
  })

  return getVerificationState({
    hasCredential: hasCredentialRecord,
    cardInactive,
    inVerifyFlow,
    hasRefreshToken: Boolean(refreshToken),
  })
}

/**
 * Reads the verification request check rule's inputs from the store.
 * `isVerified` comes from `selectVerificationState`, the one definition of "verified".
 */
export const selectVerificationRequestCheck = (state: BCState): VerificationRequestCheck => {
  const { deviceCode, userCode, deviceCodeExpiresAt } = selectDeviceCodes(state)
  const { verificationRequestId } = selectVerificationRequest(state)

  return getVerificationRequestCheck({
    isVerified: selectVerificationState(state).isVerified,
    verificationRequestId,
    deviceCode,
    userCode,
    deviceCodeExpiresAt,
  })
}
