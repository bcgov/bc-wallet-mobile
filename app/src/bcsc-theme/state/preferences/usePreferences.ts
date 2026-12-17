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
 * Deliberately not owned here:
 * - Bifold's own screens and hooks read and write these fields directly. Notably `useDeveloperMode` turns
 *   developer mode on after repeated taps; the Settings and Preface screens keep using it.
 * - Push notification and contact name preferences belong to `usePushNotifications` and `useContacts`.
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
