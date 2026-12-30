import { BCState } from '@/store'
import { CardProcess } from './card-process'

/** The card the user is verifying with. Serial and birthdate are personal data: never log them. */
export interface CardInfo {
  serial?: string
  birthdate?: Date
  cardProcess?: CardProcess
}

/**
 * Reads the card details where no hook can run: a store snapshot, including one predicted before a write
 * commits. Components read them through `useCardInfo`.
 *
 * @param state - The store, or a snapshot of it.
 * @returns The saved card details; each is undefined when none is saved.
 */
export const selectCardInfo = (state: BCState): CardInfo => {
  const { serial, birthdate, cardProcess } = state.bcscSecure
  return { serial, birthdate, cardProcess }
}
