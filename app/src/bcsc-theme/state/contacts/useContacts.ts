import { usePinnedContacts } from '@/bcsc-theme/features/contacts/services/usePinnedContacts'
import { BCState } from '@/store'
import { DispatchAction, getConnectionName, useStore } from '@bifold/core'
import { DidCommConnectionRecord } from '@credo-ts/didcomm'
import { useCallback, useMemo } from 'react'
import { selectContactNames } from './selectors'

/**
 * The contacts the user pinned and the names the user gave them, and the only way to change either.
 * Pins load in the background the first time any screen asks, and `isPinned` is `false` until they have loaded.
 * Pins are saved in the background.
 * Names are saved with the rest of the app preferences.
 *
 * @returns `isPinned` and `togglePin` for pinned contacts; `getContactName` and `renameContact` for contact names.
 *   Pin and name changes show at once. A failed background save is not reported to the caller, as before.
 */
export const useContacts = () => {
  const [store, dispatch] = useStore<BCState>()
  const { isPinned, togglePin } = usePinnedContacts()
  const contactNames = selectContactNames(store)

  /**
   * The name to show for a contact: the name the user gave it, else the contact's own label, else its alias,
   * else its ID.
   *
   * @param contact - The contact to name, such as from `useConnectionById`.
   * @returns The name to show; `''` when there is no contact.
   */
  const getContactName = useCallback(
    (contact: DidCommConnectionRecord | undefined) => getConnectionName(contact, contactNames),
    [contactNames]
  )

  /**
   * Gives a contact a name, replacing any name the user gave it before. The name is stored as given, so callers
   * trim and check it first.
   *
   * @param contactId - The ID of the contact to rename.
   * @param name - The name to show from now on.
   */
  const renameContact = useCallback(
    (contactId: string, name: string) => {
      dispatch({ type: DispatchAction.UPDATE_ALTERNATE_CONTACT_NAMES, payload: [{ [contactId]: name }] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({ isPinned, togglePin, getContactName, renameContact }),
    [isPinned, togglePin, getContactName, renameContact]
  )
}
