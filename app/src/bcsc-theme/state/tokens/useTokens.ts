import type { TokenResponse } from '@/bcsc-theme/api/hooks/useTokenApi'
import { useBCSCApiClientState } from '@/bcsc-theme/hooks/useBCSCApiClient'
import { removeAuthorizationRequestFields } from '@/bcsc-theme/services/authorization-request'
import {
  clearDeviceRegistration,
  DeviceRegistration,
  saveDeviceRegistration,
} from '@/bcsc-theme/services/device-registration'
import { deleteSessionTokens, saveSessionTokens } from '@/bcsc-theme/services/token-storage'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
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
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { refreshToken, registrationAccessToken } = selectTokens(store)

  const updateTokens = useCallback(
    async (tokens: TokenResponse) => {
      // The whole response: the client also serves the ID token, which is not saved
      if (client) {
        client.tokens = tokens
      }
      // When a response has none, native storage keeps the saved one, and so must the store
      if (tokens.refresh_token) {
        dispatch({ type: BCDispatchAction.UPDATE_SECURE_REFRESH_TOKEN, payload: [tokens.refresh_token] })
      }
      await saveSessionTokens({ refreshToken: tokens.refresh_token, accessToken: tokens.access_token }, logger)
    },
    [client, dispatch, logger]
  )

  // Storage first: unlock reads the tokens back from there, so a failed delete must not show as cleared
  const clearTokens = useCallback(async () => {
    await deleteSessionTokens()
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_REFRESH_TOKEN, payload: [] })
    client?.clearTokens()
  }, [client, dispatch])

  // Storage first: when the save fails, the previous registration is in place and its token is still returned
  const saveRegistration = useCallback(
    async (registration: DeviceRegistration) => {
      await saveDeviceRegistration(registration, logger)
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN,
        payload: [registration.registrationAccessToken],
      })
    },
    [dispatch, logger]
  )

  const clearRegistration = useCallback(async () => {
    // First, as iOS stores the tokens under the client ID cleared below
    await clearTokens()
    // The copy an Android request carried over from v3 can hold: unlock fills a missing client ID in from it,
    // which would bring back one the server has deleted
    await removeAuthorizationRequestFields(['clientID'], logger)
    await clearDeviceRegistration(logger)
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN, payload: [] })
  }, [clearTokens, dispatch, logger])

  return useMemo(
    () => ({ refreshToken, registrationAccessToken, updateTokens, clearTokens, saveRegistration, clearRegistration }),
    [refreshToken, registrationAccessToken, updateTokens, clearTokens, saveRegistration, clearRegistration]
  )
}
