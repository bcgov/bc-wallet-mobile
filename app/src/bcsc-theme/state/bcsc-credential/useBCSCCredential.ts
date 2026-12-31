import { readAccount } from '@/bcsc-theme/services/account'
import { useCardInfo } from '@/bcsc-theme/state/card-info/useCardInfo'
import { createVerifiedCredential } from '@/bcsc-theme/utils/bcsc-credential'
import { BCDispatchAction, BCState, CredentialMetadata } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { isAccountRegistered, setCredential } from 'react-native-bcsc-core'
import { BCSCCredential, selectBCSCCredential } from './selectors'

/**
 * Single source of truth for reading and writing the user's BC Services Card credential.
 *
 * Saving a record marks it active and ends the verify flow, and a check's details update never overwrites
 * newer details. Verification status is not decided here: read it from `useVerificationState`.
 *
 * @returns The credential fields and the writes that update them. The returned object only changes when a
 * credential field or the card process does, so it is safe in effect and memo dependencies.
 */
export const useBCSCCredential = () => {
  const [store, dispatch] = useStore<BCState>()
  const { credentialMetadata, hasCredentialRecord, credentialDeactivated } = selectBCSCCredential(store)
  // Owned by the verification flow; the record's card type comes from it
  const { cardProcess } = useCardInfo()

  const saveCredentialRecord = useCallback(async () => {
    const account = await readAccount()
    if (!account) {
      throw new Error('Cannot save credential record: no account found')
    }
    if (!isAccountRegistered(account)) {
      throw new Error('Cannot save credential record: the account has no registration')
    }

    await setCredential(createVerifiedCredential(account.issuer, account.clientID, cardProcess))

    dispatch({ type: BCDispatchAction.CREDENTIAL_RECORD_SAVED })
    // The saved account details describe the registration this record replaces; the next check saves the new ones
    dispatch({ type: BCDispatchAction.UPDATE_CREDENTIAL_METADATA, payload: [undefined] })
  }, [cardProcess, dispatch])

  const replaceCredentialMetadataIfUnchanged = useCallback(
    (expected: CredentialMetadata | undefined, next: CredentialMetadata) => {
      dispatch({ type: BCDispatchAction.REPLACE_CREDENTIAL_METADATA_IF_UNCHANGED, payload: [expected, next] })
    },
    [dispatch]
  )

  const clearCredentialMetadata = useCallback(() => {
    dispatch({ type: BCDispatchAction.UPDATE_CREDENTIAL_METADATA, payload: [undefined] })
  }, [dispatch])

  return useMemo(
    (): BCSCCredential & {
      /**
       * Writes the credential record to native storage, then marks it active, ends the verify flow and clears
       * the saved account details, which describe the registration the record replaces. Rejects without
       * changing anything when there is no registered account or the native write fails, so the session
       * never claims a record the next unlock lacks.
       */
      saveCredentialRecord: typeof saveCredentialRecord
      /**
       * Saves new account details only while the saved ones are still `expected`, so a check that read them
       * before a reset or a newer check cannot overwrite the newer details.
       *
       * @param expected - The details the caller read, not what this hook returns now.
       * @param next - The details to save.
       */
      replaceCredentialMetadataIfUnchanged: typeof replaceCredentialMetadataIfUnchanged
      /** Removes the saved account details and leaves the record alone. */
      clearCredentialMetadata: typeof clearCredentialMetadata
    } => ({
      credentialMetadata,
      hasCredentialRecord,
      credentialDeactivated,
      saveCredentialRecord,
      replaceCredentialMetadataIfUnchanged,
      clearCredentialMetadata,
    }),
    [
      credentialMetadata,
      hasCredentialRecord,
      credentialDeactivated,
      saveCredentialRecord,
      replaceCredentialMetadataIfUnchanged,
      clearCredentialMetadata,
    ]
  )
}
