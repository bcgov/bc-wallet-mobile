import { BCState, NonBCSCUserMetadata, ResidentialAddressDraft } from '@/store'

/** What a user verifying with non-BCSC ID has told the app about themselves. Personal data: never log it. */
export interface NonBCSCIdentity {
  /** The name and address the user gave, sent to IAS to authorize the device. */
  userMetadata?: NonBCSCUserMetadata
  /** The address form as the user last left it, kept in memory for this session only. */
  residentialAddressDraft?: ResidentialAddressDraft
}

/**
 * Picks the non-BCSC identity out of the store. Components read it through `useNonBCSCIdentity`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved name and address, and the address form draft; each is undefined when none is saved.
 */
export const selectNonBCSCIdentity = (state: BCState): NonBCSCIdentity => {
  const { userMetadata, residentialAddressDraft } = state.bcscSecure
  return { userMetadata, residentialAddressDraft }
}
