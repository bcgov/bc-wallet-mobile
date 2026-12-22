import { DEFAULT_AUTO_LOCK_TIME_MIN } from '@/constants'
import { BCState } from '@/store'
import { ProofRequestExpirationTime } from '@bifold/core'

/** Names the wallet to mediators and contacts when the user never named it. */
export const DEFAULT_WALLET_LABEL = 'BC Wallet'

/**
 * Selects the minutes of inactivity before the app locks; the default applies when the user never chose one.
 */
export const selectAutoLockTime = (state: BCState): number =>
  state.preferences.autoLockTime ?? DEFAULT_AUTO_LOCK_TIME_MIN

/**
 * Selects how long, in ms, a proof request stays open before the app treats it as expired; 0 means it never does.
 * The default applies when the user never chose one.
 */
export const selectProofRequestExpirationMs = (state: BCState): number =>
  state.preferences.proofRequestExpirationMs ?? ProofRequestExpirationTime.FortyEightHours

/**
 * Selects the URL of the mediator the agent connects through.
 */
export const selectSelectedMediator = (state: BCState): string => state.preferences.selectedMediator

/**
 * Selects the mediator URLs the user can switch between.
 */
export const selectAvailableMediators = (state: BCState): string[] => state.preferences.availableMediators

/**
 * Selects the label the wallet presents to mediators and contacts; the default applies when the name is empty.
 */
export const selectWalletLabel = (state: BCState): string => state.preferences.walletName || DEFAULT_WALLET_LABEL

/**
 * Selects whether the user has turned on developer mode.
 */
export const selectDeveloperModeEnabled = (state: BCState): boolean => Boolean(state.preferences.developerModeEnabled)
