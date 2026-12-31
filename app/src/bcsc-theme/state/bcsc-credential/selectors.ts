import { BCState, CredentialMetadata } from '@/store'

/** The user's BC Services Card credential as this device knows it. */
export interface BCSCCredential {
  /** The account details last saved from an ID token; undefined until the first check after verifying. */
  credentialMetadata?: CredentialMetadata
  /** The device holds a credential record, active or not. */
  hasCredentialRecord: boolean
  /** The record read at unlock says cancelled or expired; a later expiry is saved with the account details. */
  credentialDeactivated: boolean
}

/**
 * Reads the credential where no hook can run, such as another domain's selector. Components read it
 * through `useBCSCCredential`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved account details and the facts about the device's credential record.
 */
export const selectBCSCCredential = (state: BCState): BCSCCredential => {
  const { hasCredentialRecord, credentialDeactivated } = state.bcscSecure

  return { credentialMetadata: state.bcsc.credentialMetadata, hasCredentialRecord, credentialDeactivated }
}
