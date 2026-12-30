import type { TokenResponse } from '@/bcsc-theme/api/hooks/useTokenApi'
import { useBCSCApiClientState } from '@/bcsc-theme/hooks/useBCSCApiClient'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { deleteSessionTokens } from '@/bcsc-theme/services/token-storage'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectTokens } from './selectors'

/**
 * The tokens IAS issued to this device, and how callers save and clear them. Unlock, the secure-state clear
 * and account removal also write them, as flows.
 *
 * `updateTokens` changes what this hook returns at once; the other writes change it only after native storage.
 * Every write rejects when native storage fails.
 *
 * `updateTokens` and `clearTokens` keep the API client's in-memory copy in step, so no caller sets it. A
 * refresh the client makes on its own changes only that copy. Locking the app empties the store but leaves
 * that copy on purpose: a status push that arrives while the app is locked refreshes it.
 *
 * `clearRegistration` clears the tokens too, as they were issued to that registration. If they cannot be
 * deleted, the registration stays.
 *
 * @returns The saved tokens, each undefined when none is saved; `updateTokens` to save the ones IAS returned;
 *   `clearTokens` to delete the refresh and access tokens, which keeps the registration; `saveRegistration` to
 *   save the registration access token together with its client ID; and `clearRegistration` to clear them all.
 */
export const useTokens = () => {
  const [store, dispatch] = useStore<BCState>()
  const { client } = useBCSCApiClientState()
  const { updateTokens: saveTokens, saveRegistration, clearRegistration: clearStoredRegistration } = useSecureActions()
  const { refreshToken, registrationAccessToken } = selectTokens(store)

  const updateTokens = useCallback(
    async (tokens: TokenResponse) => {
      // The whole response: the client also serves the ID token, which is not saved
      if (client) {
        client.tokens = tokens
      }
      await saveTokens({ refreshToken: tokens.refresh_token, accessToken: tokens.access_token })
    },
    [client, saveTokens]
  )

  // Storage first: unlock reads the tokens back from there, so a failed delete must not show as cleared
  const clearTokens = useCallback(async () => {
    await deleteSessionTokens()
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_REFRESH_TOKEN, payload: [] })
    client?.clearTokens()
  }, [client, dispatch])

  const clearRegistration = useCallback(async () => {
    // First, as iOS stores the tokens under the client ID cleared next
    await clearTokens()
    await clearStoredRegistration()
  }, [clearTokens, clearStoredRegistration])

  return useMemo(
    () => ({ refreshToken, registrationAccessToken, updateTokens, clearTokens, saveRegistration, clearRegistration }),
    [refreshToken, registrationAccessToken, updateTokens, clearTokens, saveRegistration, clearRegistration]
  )
}
