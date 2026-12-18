import { useSecureActions } from '@/bcsc-theme/hooks/useSecureActions'
import { BCDispatchAction, BCState, CredentialMetadata } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { BCSCCredential, selectBCSCCredential } from './selectors'

/**
 * Single source of truth for reading and writing the user's BC Services Card credential.
 *
 * Saving a record marks it active and ends the verify flow, and a details update never overwrites a newer one.
 * Verification status is not decided here: read it from `useVerificationState`.
 *
 * @returns The credential fields and the writes that update them. The returned object only changes when a
 * credential field does, so it is safe in effect and memo dependencies.
 */
export const useBCSCCredential = () => {
  const [store, dispatch] = useStore<BCState>()
  const { saveCredentialRecord } = useSecureActions()

  const { credentialMetadata, hasCredentialRecord, credentialDeactivated } = selectBCSCCredential(store)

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
      saveCredentialRecord: () => Promise<void>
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
