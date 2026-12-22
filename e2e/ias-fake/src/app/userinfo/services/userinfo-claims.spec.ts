import { CardType, type Identity, SEED_IDENTITIES } from '../../../common/store/identity.store.js'

// LONG_DATE is built at module load, so the zone is set first: the CI runner is UTC, which would hide a missing timeZone.
// This relies on Vitest's default forks pool: a TZ change inside a worker thread does not reach ICU.
process.env.TZ = 'America/Vancouver'
const { userinfoIdentityClaims: buildClaims } = await import('./userinfo-claims.js')

const PICTURE = 'http://localhost:3000/device/picture'
const options = { pictureUrl: PICTURE, deviceExpiry: new Date('2030-01-02T03:04:05Z') }
const blankAddress = { streetAddress: '', locality: ' ', region: '', postalCode: '', country: '' }

const velma = (overrides: Partial<Identity> = {}): Identity => ({
  id: 'v',
  cardType: CardType.NonPhoto,
  birthdate: '2020-01-01',
  givenName: 'Velma',
  familyName: 'Dinkley',
  address: { streetAddress: '1 Fake Street', locality: 'Victoria', region: 'BC', postalCode: 'V8W 0A0', country: 'CA' },
  ...overrides,
})

const userinfoIdentityClaims: typeof buildClaims = (identity, opts) => {
  const claims = buildClaims(identity, opts)
  for (const value of Object.values(claims)) {
    expect(value).not.toBeNull()
    expect(value).not.toBeUndefined()
    expect(value).not.toBe('')
  }
  return claims
}

const seed = (id: string): Identity => SEED_IDENTITIES.find((identity) => identity.id === id)!

describe('userinfoIdentityClaims', () => {
  it('builds exactly these claims for Shaggy', () => {
    expect(userinfoIdentityClaims(seed('shaggy'), options)).toEqual({
      family_name: 'Rogers',
      given_name: 'Shaggy',
      given_names: 'Shaggy',
      display_name: 'Shaggy Rogers',
      birthdate: 'November 14, 1998',
      address: { formatted: '1 Fake Street\nVictoria, BC  V8W 0A0' },
      picture: PICTURE,
      card_type: 'BC Services Card Photo',
      card_expiry: 'January 2, 2030',
    })
  })

  it('leaves out family_name and trims display_name for a blank surname', () => {
    const claims = userinfoIdentityClaims(velma({ familyName: '  ' }), options)
    expect(claims).not.toHaveProperty('family_name')
    expect(claims.display_name).toBe('Velma')
  })

  it('leaves out every name claim when both names are blank, even with middle names', () => {
    const claims = userinfoIdentityClaims(velma({ givenName: '', familyName: ' ', middleNames: 'Daisy' }), options)
    for (const key of ['family_name', 'given_name', 'given_names', 'display_name'])
      expect(claims).not.toHaveProperty(key)
  })

  it('leaves out given_name and given_names for a mononym', () => {
    const claims = userinfoIdentityClaims(velma({ givenName: '', middleNames: 'Daisy' }), options)
    expect(claims).not.toHaveProperty('given_name')
    expect(claims).not.toHaveProperty('given_names')
    expect(claims.display_name).toBe('Dinkley')
  })

  it('leaves out email, email_verified, gender and a blank address', () => {
    const claims = userinfoIdentityClaims(seed('velma'), options)
    for (const key of ['email', 'email_verified', 'gender']) expect(claims).not.toHaveProperty(key)
    const blank = userinfoIdentityClaims(velma({ address: blankAddress, gender: ' ' }), options)
    expect(blank).not.toHaveProperty('address')
    expect(blank).not.toHaveProperty('gender')
  })

  it('sends the option email trimmed with email_verified, ignoring the identity, and joins middle names into given_names', () => {
    const claims = userinfoIdentityClaims(velma({ verifiedEmail: 'seed@example.test', middleNames: 'Daisy Dace' }), {
      ...options,
      email: ' velma@example.test ',
    })
    expect(claims).toMatchObject({ email: 'velma@example.test', email_verified: true, given_names: 'Velma Daisy Dace' })
    const blank = userinfoIdentityClaims(velma(), { ...options, email: '  ' })
    expect(blank).not.toHaveProperty('email')
    expect(blank).not.toHaveProperty('email_verified')
  })

  it.each([
    ['M', 'male'],
    ['F', 'female'],
    ['X', 'diverse'],
    ['U', 'unknown'],
  ])('maps gender %s to %s', (code, gender) => {
    expect(userinfoIdentityClaims(velma({ gender: code }), options).gender).toBe(gender)
  })

  it('lower-cases a gender code that is not a known one, including names on Object.prototype', () => {
    expect(userinfoIdentityClaims(velma({ gender: 'toString' }), options).gender).toBe('tostring')
    expect(userinfoIdentityClaims(velma({ gender: '__proto__' }), options).gender).toBe('__proto__')
  })

  it('gives a combo card a picture, a non-photo card none, and a non-BCSC identity neither it nor a card_type', () => {
    expect(userinfoIdentityClaims(velma({ cardType: CardType.Combo }), options)).toMatchObject({
      card_type: 'BC Services Card Combo',
      picture: PICTURE,
    })
    const nonPhoto = userinfoIdentityClaims(velma({ cardType: CardType.NonPhoto }), options)
    expect(nonPhoto.card_type).toBe('BC Services Card Non-Photo')
    expect(nonPhoto).not.toHaveProperty('picture')
    const none = userinfoIdentityClaims(velma({ cardType: CardType.NA }), options)
    expect(none).not.toHaveProperty('card_type')
    expect(none).not.toHaveProperty('picture')
  })

  it('formats both dates in UTC', () => {
    // 01:30 UTC is still June 13 in Pacific time, so a local-zone formatter fails on a developer machine.
    const claims = userinfoIdentityClaims(velma({ birthdate: '2020-01-01' }), {
      ...options,
      deviceExpiry: new Date('2035-06-14T01:30:00Z'),
    })
    expect(claims).toMatchObject({ birthdate: 'January 1, 2020', card_expiry: 'June 14, 2035' })
  })

  it('starts the address with no newline when the street is blank', () => {
    const address = { streetAddress: ' ', locality: 'Victoria', region: 'BC', postalCode: 'V8W 0A0', country: 'CA' }
    expect(userinfoIdentityClaims(velma({ address }), options).address).toEqual({ formatted: 'Victoria, BC  V8W 0A0' })
  })
})
