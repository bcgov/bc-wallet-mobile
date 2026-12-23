import { BCState } from '@/store'
import { SecurityMethod, toSecurityMethod } from './security-method'

/** How the user unlocks the app, the key that opens their wallet, and whether they have unlocked. */
export interface AppSecurity {
  /** Undefined while the app is locked: unlock loads it from the native account. */
  securityMethod?: SecurityMethod
  /** Opens the Askar wallet. Kept in memory only, so undefined while the app is locked. */
  walletKey?: string
  /** Whether the user has unlocked the app this session. */
  didAuthenticate: boolean
}

/**
 * Reads the app security state where no hook can run: a store snapshot. Components read it through
 * `useAppSecurity`.
 *
 * @param state - The store, or a snapshot of it.
 */
export const selectAppSecurity = (state: BCState): AppSecurity => {
  const { securityMethod, walletKey } = state.bcscSecure
  return {
    securityMethod: securityMethod && toSecurityMethod(securityMethod),
    walletKey,
    didAuthenticate: state.authentication.didAuthenticate,
  }
}
