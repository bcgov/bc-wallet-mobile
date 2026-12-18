import { createAccountIfMissing } from '@/bcsc-theme/services/account'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectAccount } from './selectors'

/**
 * Whether an account is known on this device and its nickname, plus creating the account and changing the
 * nickname. Not the IAS user-info account (`BCSCAccountContext`).
 *
 * `createAccount` leaves `hasAccount` alone: setting it would pull the user off Create PIN.
 * `updateNickname` saves nothing natively; that belongs to the registration update, after the server
 * accepts the name.
 *
 * @returns The account state and its actions; `createAccount` rejects with the native rejection.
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
