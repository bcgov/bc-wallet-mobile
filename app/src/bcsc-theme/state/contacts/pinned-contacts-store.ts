import { appLogger } from '@/utils/logger'
import { PersistentStorage } from '@bifold/core'

/**
 * The pinned contacts, kept in memory and saved to app storage. Private to `useContacts`: nothing else reads or
 * writes pins. The storage key and its JSON `string[]` format must not change, or pins saved by earlier builds
 * stop showing.
 */
const PINNED_CONTACTS_KEY = 'PinnedContacts'

let pinnedIds: ReadonlySet<string> = new Set()
let hydrationStarted = false
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) {
    listener()
  }
}

const startHydration = () => {
  if (hydrationStarted) {
    return
  }
  hydrationStarted = true
  void PersistentStorage.fetchValueForKey<string[]>(PINNED_CONTACTS_KEY).then((ids) => {
    pinnedIds = new Set(ids ?? [])
    notify()
  })
}

const savePinnedIds = async (ids: ReadonlySet<string>) => {
  try {
    await PersistentStorage.storeValueForKey<string[]>(PINNED_CONTACTS_KEY, Array.from(ids))
  } catch {
    appLogger.warn('Could not save the pinned contacts')
  }
}

/**
 * Listens for changes to the pinned contacts. The first listener starts the one background load of saved pins.
 *
 * @param listener - Called after every change, including when the saved pins finish loading.
 * @returns A function that stops listening.
 */
export const subscribeToPinnedContacts = (listener: () => void) => {
  listeners.add(listener)
  startHydration()
  return () => {
    listeners.delete(listener)
  }
}

/**
 * @returns The pinned contact IDs. The set is replaced on every change and never changed in place.
 */
export const getPinnedContactIds = (): ReadonlySet<string> => pinnedIds

/**
 * Pins the contact, or unpins it if it is pinned. Listeners see the change at once; the save runs in the
 * background, and a failed save is logged without any contact data and leaves the change on screen.
 *
 * @param contactId - The contact to pin or unpin.
 */
export const togglePinnedContact = (contactId: string) => {
  const next = new Set(pinnedIds)
  if (next.has(contactId)) {
    next.delete(contactId)
  } else {
    next.add(contactId)
  }
  pinnedIds = next
  void savePinnedIds(next)
  notify()
}

/**
 * Resets the module-level pinned-id store, hydration flag, and subscriber list.
 * Tests call this between cases; production code must not.
 */
export const resetPinnedContactsForTests = () => {
  pinnedIds = new Set()
  hydrationStarted = false
  listeners.clear()
}
