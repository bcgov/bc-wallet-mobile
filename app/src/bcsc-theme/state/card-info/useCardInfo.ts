import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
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
export const useCardInfo = (): CardInfo & {
  updateSerialAndBirthdate: (details: { serial?: string; birthdate?: Date }) => Promise<void>
  updateCardProcess: (cardProcess: CardProcess | null) => Promise<void>
  clearSerialAndBirthdate: () => Promise<void>
} => {
  const [store] = useStore<BCState>()
  const { updateUserInfo, updateCardProcess, deleteScannedCardData } = useSecureActions()
  const { serial, birthdate, cardProcess } = selectCardInfo(store)

  const clearSerialAndBirthdate = useCallback(async () => {
    if (serial || birthdate) {
      await deleteScannedCardData()
    }
  }, [serial, birthdate, deleteScannedCardData])

  return useMemo(
    () => ({
      serial,
      birthdate,
      cardProcess,
      updateSerialAndBirthdate: updateUserInfo,
      updateCardProcess,
      clearSerialAndBirthdate,
    }),
    [serial, birthdate, cardProcess, updateUserInfo, updateCardProcess, clearSerialAndBirthdate]
  )
}
