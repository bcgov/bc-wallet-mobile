import { BCSCAccount } from '@/bcsc-theme/contexts/BCSCAccountContext'
import { isRefreshTokenExpired } from '@/bcsc-theme/state/account/refresh-token'
import { computeSetupStepCompletion } from '@/bcsc-theme/utils/setup-step-completion'
import { BCState } from '@/store'
import { selectAccountPhase } from '../account/selectors'
import { selectTokens } from '../tokens/selectors'
import { selectVerificationRequest } from '../verification-request/selectors'
import { selectVerificationState } from '../verification/selectors'
import { getHomeNotice, HomeNotice } from './home-notice'

/** Reads the Home notice rule's inputs from the store and the in-memory account. */
export const selectHomeNotice = (state: BCState, account: BCSCAccount | null, now: Date): HomeNotice => {
  const { isVerified, isDeviceVerifiedByIas, isCardInactive, needsFreshStart } = selectVerificationState(state)
  const { verificationRequestStatus, verificationRequestId } = selectVerificationRequest(state)

  return getHomeNotice({
    isVerified,
    cardInactive: isCardInactive,
    needsFreshStart,
    deviceVerifiedByIas: isDeviceVerifiedByIas,
    refreshTokenExpired: isRefreshTokenExpired(selectTokens(state).refreshToken, now),
    requestStatus: verificationRequestStatus,
    hasVerificationRequest: Boolean(verificationRequestId),
    isIdStepCompleted: () => computeSetupStepCompletion(state).id.completed,
    accountPhase: selectAccountPhase(state, account, now),
  })
}
