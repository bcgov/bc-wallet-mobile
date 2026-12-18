import { BCDispatchAction, BCState } from '@/store'
import { DispatchAction, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import {
  selectAutoLockTime,
  selectAvailableMediators,
  selectDeveloperModeEnabled,
  selectProofRequestExpirationMs,
  selectSelectedMediator,
  selectWalletLabel,
} from './selectors'

/**
 * The user's app preferences (auto-lock time, proof request expiry, mediators, wallet name and developer mode),
 * and the only app code that writes them. Each write changes what this hook returns at once; Bifold's reducer
 * persists it in the background.
 *
 * The fields live in Bifold's `preferences` slice, and Bifold code that BCSC runs uses them directly:
 * - Bifold's reducer saves the slice and loads it at startup.
 * - Bifold's `useDeveloperMode` turns developer mode on after repeated taps; the Settings and Preface screens
 *   keep using it on purpose.
 * - Bifold's `CredentialDetails` and `ProofRequest` screens read `developerModeEnabled` to show debug details.
 * Moving a field off that slice breaks those readers. Developer mode is the only field they read, so moving it
 * means Bifold has to take the value from the app first (through its container) instead of from the store.
 *
 * Push notification and contact name preferences belong to `usePushNotifications` and `useContacts`.
 *
 * @returns Each preference with its default applied, and a write for each.
 */
export const usePreferences = () => {
  const [store, dispatch] = useStore<BCState>()

  const autoLockTime = selectAutoLockTime(store)
  const proofRequestExpirationMs = selectProofRequestExpirationMs(store)
  const selectedMediator = selectSelectedMediator(store)
  const availableMediators = selectAvailableMediators(store)
  const walletLabel = selectWalletLabel(store)
  const developerModeEnabled = selectDeveloperModeEnabled(store)

  const updateAutoLockTime = useCallback(
    (minutes: number) => dispatch({ type: DispatchAction.AUTO_LOCK_TIME, payload: [minutes] }),
    [dispatch]
  )

  const updateProofRequestExpiration = useCallback(
    (ms: number) => dispatch({ type: DispatchAction.PROOF_REQUEST_EXPIRATION_TIME, payload: [ms] }),
    [dispatch]
  )

  const setSelectedMediator = useCallback(
    (url: string) => dispatch({ type: DispatchAction.SET_SELECTED_MEDIATOR, payload: [url] }),
    [dispatch]
  )

  // The reducer ignores a URL already in the list
  const addAvailableMediator = useCallback(
    (url: string) => dispatch({ type: DispatchAction.ADD_AVAILABLE_MEDIATOR, payload: [url] }),
    [dispatch]
  )

  // The reducer keeps the selected mediator listed, since it is in use
  const removeAvailableMediator = useCallback(
    (url: string) => dispatch({ type: BCDispatchAction.REMOVE_AVAILABLE_MEDIATOR, payload: [url] }),
    [dispatch]
  )

  const updateWalletName = useCallback(
    (name: string) => dispatch({ type: DispatchAction.UPDATE_WALLET_NAME, payload: [name] }),
    [dispatch]
  )

  const updateDeveloperMode = useCallback(
    (enabled: boolean) => dispatch({ type: DispatchAction.ENABLE_DEVELOPER_MODE, payload: [enabled] }),
    [dispatch]
  )

  return useMemo(
    () => ({
      autoLockTime,
      updateAutoLockTime,
      proofRequestExpirationMs,
      updateProofRequestExpiration,
      selectedMediator,
      availableMediators,
      setSelectedMediator,
      addAvailableMediator,
      removeAvailableMediator,
      walletLabel,
      updateWalletName,
      developerModeEnabled,
      updateDeveloperMode,
    }),
    [
      autoLockTime,
      updateAutoLockTime,
      proofRequestExpirationMs,
      updateProofRequestExpiration,
      selectedMediator,
      availableMediators,
      setSelectedMediator,
      addAvailableMediator,
      removeAvailableMediator,
      walletLabel,
      updateWalletName,
      developerModeEnabled,
      updateDeveloperMode,
    ]
  )
}
