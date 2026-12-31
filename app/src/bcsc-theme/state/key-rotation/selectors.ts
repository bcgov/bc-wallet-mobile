import { BCState } from '@/store'

/** What the app knows about rotating this device's signing key. */
export interface KeyRotation {
  /** When a rotation was last attempted, successful or not, as an ISO string; undefined when never attempted. */
  lastKeyRotationAttemptAt?: string
}

/**
 * Reads the key rotation details where no hook can run. Components read them through `useKeyRotation`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The key rotation details, with the attempt time exactly as stored (not validated).
 */
export const selectKeyRotation = (state: BCState): KeyRotation => {
  const { lastKeyRotationAttemptAt } = state.bcsc
  return { lastKeyRotationAttemptAt }
}
