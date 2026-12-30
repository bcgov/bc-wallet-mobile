import type { BCSCCardProcess } from 'react-native-bcsc-core'

/** The identification process IAS assigns a card, or the user picks by choosing other ID. */
export enum CardProcess {
  BCSCPhoto = 'IDIM L3 Remote BCSC Photo Identity Verification',
  BCSCNonPhoto = 'IDIM L3 Remote BCSC Non-Photo Identity Verification',
  NonBCSC = 'IDIM L3 Remote Non-BCSC Identity Verification',
  None = 'N/A',
}

/**
 * Reads the process saved in native storage.
 *
 * Converts by value, so a string outside the enum (native storage keeps a plain string, including one
 * carried over from v3) reaches readers unchanged. A test pins the two enums to the same values, which is
 * why retyping through `string` is safe.
 *
 * @param stored - The process native storage holds.
 * @returns The same process as the app's enum, or undefined when none is saved.
 */
export const toCardProcess = (stored: BCSCCardProcess | undefined): CardProcess | undefined =>
  stored as string as CardProcess | undefined

/**
 * Converts a process for saving in native storage.
 *
 * @param cardProcess - The app's process; null clears it.
 * @returns The same process as native storage's enum, or undefined when there is none.
 */
export const toNativeCardProcess = (cardProcess: CardProcess | null | undefined): BCSCCardProcess | undefined =>
  (cardProcess ?? undefined) as string as BCSCCardProcess | undefined
