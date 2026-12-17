import { createAccountIfMissing } from '@/bcsc-theme/services/account'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectAccount } from './selectors'

/**
 * Whether an account is known on this device and its nickname, and the way to create the account and
 * change its nickname. Not the IAS user-info account (`BCSCAccountContext`).
 *
 * `createAccount` does not change `hasAccount`: the root routes on it, and setting it would pull the user
 * off Create PIN. Startup, sign-in and logout set it. `updateNickname` changes what this hook returns at
 * once and saves nothing natively: the native save belongs to the registration update, after the server
 * accepts the name.
 *
 * @returns `hasAccount` and `nickname`; `createAccount` to save the account unless one exists (true when it
 *   created one; rejects with the native rejection) and `updateNickname`.
 */
export const useAccount = () => {
  const [store, dispatch] = useStore<BCState>()
  const { hasAccount, nickname } = selectAccount(store)

  const updateNickname = useCallback(
    (newNickname: string) => {
      dispatch({ type: BCDispatchAction.UPDATE_NICKNAME, payload: [newNickname] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({ hasAccount, nickname, createAccount: createAccountIfMissing, updateNickname }),
    [hasAccount, nickname, updateNickname]
  )
}
