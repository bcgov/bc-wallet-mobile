import { BCDispatchAction, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectKeyRotation } from './selectors'

/**
 * When a signing key rotation was last attempted, and the only way to record a new attempt.
 * An app reset clears it.
 *
 * @returns The last attempt time, and `recordKeyRotationAttempt` to record an attempt made now. It only records:
 *   it does not rotate the key.
 */
export const useKeyRotation = () => {
  const [store, dispatch] = useStore<BCState>()
  const { lastKeyRotationAttemptAt } = selectKeyRotation(store)

  const recordKeyRotationAttempt = useCallback(() => {
    dispatch({ type: BCDispatchAction.KEY_ROTATION_ATTEMPTED, payload: [new Date().toISOString()] })
  }, [dispatch])

  return useMemo(
    () => ({ lastKeyRotationAttemptAt, recordKeyRotationAttempt }),
    [lastKeyRotationAttemptAt, recordKeyRotationAttempt]
  )
}
