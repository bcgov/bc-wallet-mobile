import { BCState } from '@/store'
import { DispatchAction, getConnectionName, useStore } from '@bifold/core'
import { DidCommConnectionRecord } from '@credo-ts/didcomm'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { getPinnedContactIds, subscribeToPinnedContacts, togglePinnedContact } from './pinned-contacts-store'
import { selectContactNames } from './selectors'

/**
 * The contacts the user pinned and the names the user gave them, and the only way to change either.
 * Pins load in the background the first time any screen asks, so `isPinned` is `false` until they have loaded.
 *
 * @returns `isPinned` and `togglePin` for pins; `getContactName` and `renameContact` for names.
 *   Changes show at once. A pin whose background save fails stays on screen and is logged without contact data;
 *   a restart shows the pins as they were last saved.
 */
export const useContacts = () => {
  const [store, dispatch] = useStore<BCState>()
  const pinnedIds = useSyncExternalStore(subscribeToPinnedContacts, getPinnedContactIds, getPinnedContactIds)
  const contactNames = selectContactNames(store)

  const isPinned = useCallback((contactId: string) => pinnedIds.has(contactId), [pinnedIds])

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
   */
  const renameContact = useCallback(
    (contactId: string, name: string) => {
      dispatch({ type: DispatchAction.UPDATE_ALTERNATE_CONTACT_NAMES, payload: [{ [contactId]: name }] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({ isPinned, togglePin: togglePinnedContact, getContactName, renameContact }),
    [isPinned, getContactName, renameContact]
  )
}
