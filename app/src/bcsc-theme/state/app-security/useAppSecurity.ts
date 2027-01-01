import { BCDispatchAction, BCState } from '@/store'
import { DispatchAction, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
/* eslint-disable no-restricted-imports -- the one owner of these: reads and saves go through here */
import {
  getAccountSecurityMethod,
  getHideDeviceAuthPrepFlag,
  setAccountSecurityMethod,
  setHideDeviceAuthPrepFlag,
} from 'react-native-bcsc-core'
/* eslint-enable no-restricted-imports */
import { SecurityMethod, toNativeSecurityMethod, toSecurityMethod } from './security-method'
import { selectAppSecurity } from './selectors'

const readSecurityMethod = async (): Promise<SecurityMethod> => toSecurityMethod(await getAccountSecurityMethod())

const readDeviceAuthInfoDismissed = async (): Promise<boolean> => (await getHideDeviceAuthPrepFlag()) === true

const dismissDeviceAuthInfo = async (): Promise<void> => {
  await setHideDeviceAuthPrepFlag(true)
}

/**
 * How the user unlocks the app, the key that opens their wallet and whether they have unlocked, and how screens
 * update them. Unlock, sign-in and the secure-state clear also write them, as flows. It also owns the device
 * authentication info screen's "don't show again" choice, which a reset clears on iOS and keeps on Android.
 *
 * `updateSecurityMethod` saves to the native account before the hook returns the new method: unlock reads it
 * from there, so a failed save must not show as done.
 *
 * @returns The app security state; `updateSecurityMethod` to save a new method; `readSecurityMethod` to read
 *   the method saved on the native account rather than the loaded one, which is none before unlock (both
 *   reject with the native rejection); `readDeviceAuthInfoDismissed` and `dismissDeviceAuthInfo` to read and save
 *   the "don't show again" choice, which work before unlock (both reject with the native rejection);
 *   `updateWalletKey` to set the wallet key (undefined clears it); and `updateDidAuthenticate` to set whether the
 *   user has unlocked. It only sets the flag: the wallet key and the rest of secure state stay in memory, so lock
 *   with `logout` in `useSecureActions`. Unlocking goes through `handleSuccessfulAuth`, which also loads secure
 *   state and sets `hasAccount`.
 */
export const useAppSecurity = () => {
  const [store, dispatch] = useStore<BCState>()
  const { securityMethod, walletKey, didAuthenticate } = selectAppSecurity(store)

  const updateSecurityMethod = useCallback(
    async (method: SecurityMethod) => {
      await setAccountSecurityMethod(toNativeSecurityMethod(method))
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_SECURITY_METHOD, payload: [method] })
    },
    [dispatch]
  )

  const updateWalletKey = useCallback(
    (newWalletKey?: string) => {
      dispatch({ type: BCDispatchAction.UPDATE_SECURE_WALLET_KEY, payload: [newWalletKey] })
    },
    [dispatch]
  )

  const updateDidAuthenticate = useCallback(
    (authenticated: boolean) => {
      dispatch({ type: DispatchAction.DID_AUTHENTICATE, payload: [authenticated] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({
      securityMethod,
      walletKey,
      didAuthenticate,
      updateSecurityMethod,
      readSecurityMethod,
      readDeviceAuthInfoDismissed,
      dismissDeviceAuthInfo,
      updateWalletKey,
      updateDidAuthenticate,
    }),
    [securityMethod, walletKey, didAuthenticate, updateSecurityMethod, updateWalletKey, updateDidAuthenticate]
  )
}
