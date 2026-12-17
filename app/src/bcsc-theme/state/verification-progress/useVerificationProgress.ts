import { AccountSetupType, BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectVerificationProgress } from './selectors'

/**
 * The verification progress (the verify prompt's answer, whether verification is started, and the chosen setup
 * type), and the only way to save it.
 *
 * Every write changes what this hook returns at once. Starting verification also enters the verify flow, so it
 * stays with `continueVerificationProcess`.
 *
 * @returns The saved progress; `updateVerificationSkipped`, `updateVerificationStarted` and
 *   `updateAccountSetupType` to save each part (an undefined setup type clears it).
 */
export const useVerificationProgress = () => {
  const [store, dispatch] = useStore<BCState>()
  const { verificationSkipped, verificationStarted, accountSetupType } = selectVerificationProgress(store)

  const updateVerificationSkipped = useCallback(
    (skipped: boolean) => {
      dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [skipped] })
    },
    [dispatch]
  )

  const updateVerificationStarted = useCallback(
    (started: boolean) => {
      dispatch({ type: BCDispatchAction.SET_VERIFICATION_STARTED, payload: [started] })
    },
    [dispatch]
  )

  const updateAccountSetupType = useCallback(
    (setupType?: AccountSetupType) => {
      dispatch({ type: BCDispatchAction.ACCOUNT_SETUP_TYPE, payload: setupType ? [setupType] : [] })
    },
    [dispatch]
  )

  return useMemo(
    () => ({
      verificationSkipped,
      verificationStarted,
      accountSetupType,
      updateVerificationSkipped,
      updateVerificationStarted,
      updateAccountSetupType,
    }),
    [
      verificationSkipped,
      verificationStarted,
      accountSetupType,
      updateVerificationSkipped,
      updateVerificationStarted,
      updateAccountSetupType,
    ]
  )
}
