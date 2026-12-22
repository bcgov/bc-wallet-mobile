import { randomInt } from 'node:crypto'

import { CardType, type Identity, type IdentityAddress } from '../../../common/store/identity.store.js'

const UNDER_AGE = 12
const PHOTO_CARD_OPTIONS = 'video_call back_check counter'
const GIVEN_NAMES = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Finley', 'Harper', 'Jordan', 'Morgan', 'Riley']
const CITIES = ['Victoria', 'Vancouver', 'Kelowna', 'Nanaimo', 'Prince George', 'Kamloops', 'Surrey', 'Burnaby']
const GENDERS = ['M', 'F', 'X']
const POSTAL_LETTERS = 'ABCEGHJKLMNPRSTVXY'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

const pick = <T>(items: readonly T[]): T => items[randomInt(items.length)]
const letters = (alphabet: string, count: number): string =>
  Array.from({ length: count }, () => alphabet[randomInt(alphabet.length)]).join('')

const dateParts = (iso: string): [number, number, number] => {
  const [year, month, day] = iso.split('-').map(Number)
  return [year, month, day]
}

const fullYears = (birthdate: string, now: Date): number => {
  const [year, month, day] = dateParts(birthdate)
  const years = now.getUTCFullYear() - year
  const birthdayPassed = now.getUTCMonth() + 1 > month || (now.getUTCMonth() + 1 === month && now.getUTCDate() >= day)
  return birthdayPassed ? years : years - 1
}

/**
 * Absent means device authorization's default. The options are fixed here, at creation.
 */
export const verificationOptionsFor = (cardType: CardType, birthdate: string, now: Date): string | undefined => {
  if (fullYears(birthdate, now) < UNDER_AGE) return 'counter'
  return cardType === CardType.NonPhoto ? undefined : PHOTO_CARD_OPTIONS
}

const CARD_VALID_YEARS = 5

const isLeapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

/** Today's month and day in `year`; 29 Feb falls back to 28 Feb when `year` is not a leap year. */
const sameDayIn = (year: number, now: Date): string => {
  const month = now.getUTCMonth() + 1
  let day = now.getUTCDate()
  if (month === 2 && day === 29 && !isLeapYear(year)) day = 28
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export const randomBirthdate = (from: number, to: number, now: Date): string =>
  sameDayIn(now.getUTCFullYear() - randomInt(from, to + 1), now)

/** A new card expires five years from today. */
export const cardExpiryFor = (now: Date): string => sameDayIn(now.getUTCFullYear() + CARD_VALID_YEARS, now)

/** The app's serial pattern is 3 to 15 alphanumerics; this is a letter and eight digits. */
export const randomCsn = (): string => `C${String(randomInt(100_000_000)).padStart(8, '0')}`

/** True when a persona holds the serial or a renewal or replacement retired it. */
export const isCsnIssued = (identities: readonly Identity[], csn: string): boolean =>
  identities.some(
    (identity) => identity.csn === csn || identity.card?.supersededSerials?.some((retired) => retired.csn === csn)
  )

/** A serial `isTaken` does not reject. */
export const freshCsn = (isTaken: (csn: string) => boolean): string => {
  let csn = randomCsn()
  while (isTaken(csn)) csn = randomCsn()
  return csn
}

export const randomSurname = (): string => `FAKE${letters(UPPER, 8)}`
export const randomGivenName = (): string => pick(GIVEN_NAMES)
export const randomGender = (): string => pick(GENDERS)
export const randomStreet = (): string => `${randomInt(1, 9999)} FAKE ST`
export const randomPostalCode = (): string => {
  const letter = () => letters(POSTAL_LETTERS, 1)
  return `V${randomInt(10)}${letter()} ${randomInt(10)}${letter()}${randomInt(10)}`
}
export const randomLocation = (): Pick<IdentityAddress, 'locality' | 'region' | 'country'> => ({
  locality: pick(CITIES),
  region: 'BC',
  country: 'CA',
})
