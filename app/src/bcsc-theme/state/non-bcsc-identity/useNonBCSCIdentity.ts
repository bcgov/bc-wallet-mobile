import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState, NonBCSCUserMetadata } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectNonBCSCIdentity } from './selectors'

/**
 * The name and address of a user verifying with non-BCSC ID, and the address form they left unsaved, with
 * the only way to save or clear them.
 *
 * `updateUserMetadata` saves the parts it is given and keeps the others as this render read them, so a step
 * saves everything it collected in one call. A save changes what this hook returns at once, then waits for
 * native storage, where the next unlock reads the name and address, and rejects if that write fails. A part
 * given as `undefined` is removed from memory only: native storage keeps it until the authorization request
 * is cleared, so the next unlock brings it back.
 *
 * `clearUserMetadata` removes the name and address from memory and keeps the draft. It writes no native
 * storage, so it cannot fail; their native copy goes when the authorization request is cleared.
 *
 * `updateResidentialAddressDraft` keeps or discards the address form, in memory only. A draft is kept only
 * while a name or address is saved, so one written after a lock cannot come back.
 *
 * @returns The saved name and address and the address form draft (each undefined when none is saved), and
 *   the three writes above.
 */
export const useNonBCSCIdentity = () => {
  const [store] = useStore<BCState>()
  const { updateUserMetadata: saveUserMetadata, updateResidentialAddressDraft } = useSecureActions()
  const { userMetadata, residentialAddressDraft } = selectNonBCSCIdentity(store)

  const updateUserMetadata = useCallback(
    (update: NonBCSCUserMetadata) => saveUserMetadata({ ...userMetadata, ...update }),
    [saveUserMetadata, userMetadata]
  )

  const clearUserMetadata = useCallback(() => {
    // Clearing writes no native storage, so there is no failure to report
    void saveUserMetadata(null)
  }, [saveUserMetadata])

  return useMemo(
    () => ({
      userMetadata,
      residentialAddressDraft,
      updateUserMetadata,
      clearUserMetadata,
      updateResidentialAddressDraft,
    }),
    [userMetadata, residentialAddressDraft, updateUserMetadata, clearUserMetadata, updateResidentialAddressDraft]
  )
}
