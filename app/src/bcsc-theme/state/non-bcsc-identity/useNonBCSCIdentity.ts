import { saveAuthorizationRequestFields } from '@/bcsc-theme/services/authorization-request'
import { BCDispatchAction, BCState, NonBCSCUserMetadata, ResidentialAddressDraft } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useMemo, useRef } from 'react'
import { NativeAuthorizationRequest } from 'react-native-bcsc-core'
import { selectNonBCSCIdentity } from './selectors'

/**
 * Maps the name and address to the authorization request fields that unlock rebuilds them from, laid out the
 * way the IAS apps store them.
 *
 * @param userMetadata - The name and address to save.
 * @returns The fields to save; a missing part adds none.
 */
const toAuthorizationRequestFields = ({ name, address }: NonBCSCUserMetadata): Partial<NativeAuthorizationRequest> => ({
  ...(name && { firstName: name.first, lastName: name.last, middleNames: name.middle }),
  ...(address && {
    address: {
      streetAddress: address.streetAddress2
        ? `${address.streetAddress}\n${address.streetAddress2}`
        : address.streetAddress,
      locality: address.city,
      postalCode: address.postalCode,
      country: address.country,
      region: address.province,
    },
  }),
})

/**
 * The name and address of a user verifying with non-BCSC ID, and the address form they left unsaved, with
 * the only way to save or clear them.
 *
 * `updateUserMetadata` saves the parts it is given and keeps the others as this hook last read or wrote them,
 * so a second save in the same handler keeps what the first saved. A save changes what this hook returns at
 * once, then waits for native storage, where the next unlock reads the name and address, and rejects if that
 * write fails. A part given as `undefined` is removed from memory only: native storage keeps it until the
 * authorization request is cleared, so the next unlock brings it back.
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
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { userMetadata, residentialAddressDraft } = selectNonBCSCIdentity(store)

  // The latest name and address, updated by each write too, so a second save in one handler keeps the first
  const userMetadataRef = useRef(userMetadata)
  userMetadataRef.current = userMetadata

  const updateUserMetadata = useCallback(
    async (update: NonBCSCUserMetadata) => {
      const saved = { ...userMetadataRef.current, ...update }
      userMetadataRef.current = saved
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_METADATA, payload: [saved] })
      await saveAuthorizationRequestFields(toAuthorizationRequestFields(saved), logger)
    },
    [dispatch, logger]
  )

  const clearUserMetadata = useCallback(() => {
    userMetadataRef.current = undefined
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_METADATA, payload: [undefined] })
  }, [dispatch])

  const updateResidentialAddressDraft = useCallback(
    (draft: ResidentialAddressDraft | undefined) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT, payload: [draft] })
    },
    [dispatch]
  )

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
