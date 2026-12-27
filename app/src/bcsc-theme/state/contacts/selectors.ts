import { BCState } from '@/store'

/**
 * Reads the names the user gave their contacts where no hook can run. Components read names through
 * `useContacts`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved names by contact ID.
 */
export const selectContactNames = (state: BCState): Readonly<Record<string, string>> =>
  state.preferences.alternateContactNames
