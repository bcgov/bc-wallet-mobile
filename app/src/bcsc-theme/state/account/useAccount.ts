import { createAccountIfMissing, saveAccountNickname } from '@/bcsc-theme/services/account'
import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectAccount } from './selectors'

/**
 * Whether an account is known on this device and its nickname, plus every write to the account. Not the IAS user-info account (`BCSCAccountContext`).
 *
 * `createAccount` leaves `hasAccount` alone: setting it would pull the user off Create PIN.
 * `updateNickname` changes only the store. `persistNickname` saves only to the native account, once the
 * server has accepted the name. They stay separate because the two saves happen at different points.
 *
 * @returns The account state and its actions; `createAccount` and `persistNickname` reject with the native
 *   rejection.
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
    () => ({
      hasAccount,
      nickname,
      createAccount: createAccountIfMissing,
      updateNickname,
      persistNickname: saveAccountNickname,
    }),
    [hasAccount, nickname, updateNickname]
  )
}
