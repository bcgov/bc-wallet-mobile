import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo, useRef } from 'react'
import { CardProcess } from './card-process'
import { CardInfo, selectCardInfo } from './selectors'

/**
 * The card details a user verifies with, and the only way to save or clear them.
 *
 * Each write waits for native storage and rejects if that write fails, but the order differs. A save of
 * the serial or birthdate changes what this hook returns first; after a rejected save the new values stay
 * until the next unlock reads the saved ones. A change of the card process, and a clear of the serial and
 * birthdate, write native storage first and change what this hook returns only once that succeeds, so a
 * rejection leaves the previous values. Callbacks keep their identity across renders.
 *
 * @returns The serial, birthdate and card process (each undefined when none is saved), and the writes:
 *   `updateSerialAndBirthdate` to save either, `updateCardProcess` to set or clear the process, and
 *   `clearSerialAndBirthdate` to remove both while keeping the process.
 */
export const useCardInfo = () => {
  const [store] = useStore<BCState>()
  const { updateUserInfo, updateCardProcess: saveCardProcess, deleteScannedCardData } = useSecureActions()
  const { serial, birthdate, cardProcess } = selectCardInfo(store)

  // Read through a ref, so a clear captured by an earlier render sees what was saved since
  const savedRef = useRef<CardInfo>({ serial, birthdate, cardProcess })
  savedRef.current = { serial, birthdate, cardProcess }

  const updateSerialAndBirthdate = useCallback(
    (details: { serial?: string; birthdate?: Date }): Promise<void> => updateUserInfo(details),
    [updateUserInfo]
  )

  const updateCardProcess = useCallback(
    (nextCardProcess: CardProcess | null): Promise<void> => saveCardProcess(nextCardProcess),
    [saveCardProcess]
  )

  const clearSerialAndBirthdate = useCallback(async (): Promise<void> => {
    if (savedRef.current.serial || savedRef.current.birthdate) {
      await deleteScannedCardData()
    }
  }, [deleteScannedCardData])

  return useMemo(
    () => ({ serial, birthdate, cardProcess, updateSerialAndBirthdate, updateCardProcess, clearSerialAndBirthdate }),
    [serial, birthdate, cardProcess, updateSerialAndBirthdate, updateCardProcess, clearSerialAndBirthdate]
  )
}
