import { BCState } from '@/store'

/** The device authorization IAS issued for an unfinished verification. */
export interface DeviceCodes {
  /** Exchanged for the device's tokens once IAS approves the verification. A secret: never log it. */
  deviceCode?: string
  /** The code the user shows to verify in person. A secret: never log it. */
  userCode?: string
  /** When IAS stops accepting the device code. IAS can move it later, for example when evidence is submitted. */
  deviceCodeExpiresAt?: Date
}

/**
 * Reads the device codes where no hook can run: a store snapshot, including one predicted before a write
 * commits. Components read them through `useDeviceCodes`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved codes; each is undefined when none is saved.
 */
export const selectDeviceCodes = (state: BCState): DeviceCodes => {
  const { deviceCode, userCode, deviceCodeExpiresAt } = state.bcscSecure
  return { deviceCode, userCode, deviceCodeExpiresAt }
}
