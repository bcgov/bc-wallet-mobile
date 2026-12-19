import { BCState } from '@/store'

// One shared identity, so a store with no saved names never looks changed to a memo or effect
const NO_CONTACT_NAMES: Readonly<Record<string, string>> = Object.freeze({})

/**
 * Reads the names the user gave their contacts where no hook can run. Components read names through
 * `useContacts`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved names by contact ID; empty when the user has not renamed any contact.
 */
export const selectContactNames = (state: BCState): Readonly<Record<string, string>> =>
  state.preferences.alternateContactNames ?? NO_CONTACT_NAMES
