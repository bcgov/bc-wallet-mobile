import { randomInt } from 'node:crypto'

// No I, O or digits, so a code is easy to read and type.
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const PAIRING_CODE_LENGTH = 6

/** Draws a code the store does not already hold; `pick` is injectable so a spec can force a collision. */
export const newPairingCode = (
  isTaken: (code: string) => boolean,
  pick: (max: number) => number = (max) => randomInt(max)
): string => {
  for (;;) {
    const code = Array.from(
      { length: PAIRING_CODE_LENGTH },
      () => PAIRING_CODE_ALPHABET[pick(PAIRING_CODE_ALPHABET.length)]
    ).join('')
    if (!isTaken(code)) return code
  }
}
