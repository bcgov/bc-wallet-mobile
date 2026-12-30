import { BCSCAccount } from '@/bcsc-theme/contexts/BCSCAccountContext'
import { BCState } from '@/store'
import { selectTokens } from '../tokens/selectors'
import { selectVerificationState } from '../verification/selectors'
import { AccountPhase, getAccountPhase } from './account-phase'
import { isRefreshTokenExpired } from './refresh-token'

export interface Account {
  /**
   * An account is known on this device; the root routes on it. Set when startup finds the stored
   * record, on sign-in and on logout. Creating the account does not set it.
   */
  hasAccount: boolean
  nickname?: string
}

/**
 * Reads the account where no hook can run: a store snapshot. Components read it through `useAccount`.
 * Values pass through as stored: callers apply their own trim and fallback.
 */
export const selectAccount = (state: BCState): Account => ({
  hasAccount: state.bcsc.hasAccount,
  nickname: state.bcsc.selectedNickname,
})

/**
 * Reads the expiry rule's inputs from the store and the in-memory account.
 * `isVerified` and `isCardInactive` come from `selectVerificationState`, the one definition of each.
 */
export const selectAccountPhase = (state: BCState, account: BCSCAccount | null, now: Date): AccountPhase => {
  const { isVerified, isCardInactive } = selectVerificationState(state)

  return getAccountPhase(
    {
      isVerified,
      cardInactive: isCardInactive,
      credentialExpired: isRefreshTokenExpired(selectTokens(state).refreshToken, now),
      cardExpiresAt: account?.account_expiration_date,
    },
    now
  )
}
