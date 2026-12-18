import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo, useRef } from 'react'
import { CardProcess } from './card-process'
import { CardInfo, selectCardInfo } from './selectors'

/**
 * The card details a user verifies with, and the only way to save or clear them.
 *
 * Writes reject if native storage fails. A serial or birthdate save updates state first, so the new values
 * stay after a rejection; a process change or a clear writes native storage first, so a rejection leaves
 * the previous values.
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
