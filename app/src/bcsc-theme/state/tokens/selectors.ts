import { BCState } from '@/store'

/** The tokens IAS issued to this device, except the access token: the API client holds and renews it. */
export interface Tokens {
  /** Renews the session; held once IAS has verified the device. A secret: never log it. */
  refreshToken?: string
  /** Manages the device's registration, and belongs to its client ID. A secret: never log it. */
  registrationAccessToken?: string
}

/**
 * Reads the tokens where no hook can run: a store snapshot, including one predicted before a write
 * commits. Components read them through `useTokens`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved tokens; each is undefined when none is saved.
 */
export const selectTokens = (state: BCState): Tokens => {
  const { refreshToken, registrationAccessToken } = state.bcscSecure
  return { refreshToken, registrationAccessToken }
}
