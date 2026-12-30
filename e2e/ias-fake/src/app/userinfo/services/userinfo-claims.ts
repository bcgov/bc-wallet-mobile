import { CardType, type Identity } from '../../../common/store/identity.store.js'
import { CARD_TYPE } from '../../token/services/id-token-claims.js'
import type { UserinfoIdentityClaims } from '../dto/userinfo-claims.dto.js'

const GENDER: Record<string, string> = { M: 'male', F: 'female', X: 'diverse', U: 'unknown' }

// UTC, so the day never shifts with the machine's zone.
const LONG_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

const present = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim()
  return trimmed === '' ? undefined : trimmed
}

const longDate = (date: Date): string => LONG_DATE.format(date)

const isoDate = (isoDay: string): string => {
  const [year, month, day] = isoDay.split('-').map(Number)
  return longDate(new Date(Date.UTC(year, month - 1, day)))
}

const formattedAddress = (address: Identity['address']): string | undefined => {
  const street = present(address.streetAddress)
  const locality = present(address.locality)
  const region = present(address.region)
  const postalCode = present(address.postalCode)
  if ([street, locality, region, postalCode, present(address.country)].every((part) => part === undefined)) {
    return undefined
  }
  // Two spaces before the postal code, no country.
  return `${street === undefined ? '' : `${street}\n`}${locality ?? ''}, ${region ?? ''}  ${postalCode ?? ''}`
}

type NameClaims = Pick<UserinfoIdentityClaims, 'family_name' | 'given_name' | 'given_names' | 'display_name'>

const nameClaims = (identity: Identity): NameClaims => {
  const givenName = present(identity.givenName)
  const familyName = present(identity.familyName)
  const displayName = [givenName, familyName].filter((part) => part !== undefined).join(' ')
  const givenNames = [givenName, present(identity.middleNames)].filter((part) => part !== undefined).join(' ')
  return {
    ...(familyName === undefined ? {} : { family_name: familyName }),
    ...(givenName === undefined ? {} : { given_name: givenName, given_names: givenNames }),
    ...(displayName === '' ? {} : { display_name: displayName }),
  }
}

const genderName = (code: string): string => (Object.hasOwn(GENDER, code) ? GENDER[code] : code.toLowerCase())

const hasPhoto = (cardType: CardType): boolean => cardType === CardType.Combo || cardType === CardType.Standalone

/**
 * A missing or blank value has no key, never null.
 * `deviceExpiry` is the test API's expiry for the device when set, else when its refresh-token grant ends.
 */
export const userinfoIdentityClaims = (
  identity: Identity,
  options: { pictureUrl: string; deviceExpiry: Date; email?: string }
): UserinfoIdentityClaims => {
  const gender = present(identity.gender)
  const email = present(options.email)
  const address = formattedAddress(identity.address)
  const cardType = CARD_TYPE[identity.cardType]

  return {
    ...nameClaims(identity),
    birthdate: isoDate(identity.birthdate),
    ...(gender === undefined ? {} : { gender: genderName(gender) }),
    ...(address === undefined ? {} : { address: { formatted: address } }),
    ...(email === undefined ? {} : { email, email_verified: true as const }),
    ...(hasPhoto(identity.cardType) ? { picture: options.pictureUrl } : {}),
    ...(cardType === undefined ? {} : { card_type: cardType }),
    card_expiry: longDate(options.deviceExpiry),
  }
}
