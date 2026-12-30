import { CardType, type Identity } from '../../../common/store/identity.store.js'
import { cardExpiryFor, freshCsn, isCsnIssued, randomBirthdate, verificationOptionsFor } from './card-identity.js'

describe('verificationOptionsFor', () => {
  const now = new Date('2026-06-15T12:00:00Z')
  const PHOTO = 'video_call back_check counter'

  it.each([
    [CardType.Combo, '2014-06-15', PHOTO],
    [CardType.Combo, '2014-06-16', 'counter'],
    [CardType.Standalone, '1990-01-01', PHOTO],
    [CardType.Standalone, '2020-01-01', 'counter'],
    [CardType.Standalone, '2026-06-15', 'counter'],
    [CardType.NonPhoto, '1990-01-01', undefined],
    [CardType.NonPhoto, '2014-06-15', undefined],
    [CardType.NonPhoto, '2020-01-01', 'counter'],
  ])('gives a %s card born %s the options %s', (cardType, birthdate, expected) => {
    expect(verificationOptionsFor(cardType, birthdate, now)).toBe(expected)
  })

  it('turns a 29 February holder 12 on 29 February', () => {
    expect(verificationOptionsFor(CardType.Combo, '2012-02-29', new Date('2024-02-28T00:00:00Z'))).toBe('counter')
    expect(verificationOptionsFor(CardType.Combo, '2012-02-29', new Date('2024-02-29T00:00:00Z'))).toBe(PHOTO)
  })

  it('turns a holder 12 on the birthday', () => {
    expect(verificationOptionsFor(CardType.Combo, '2014-02-28', new Date('2026-02-27T00:00:00Z'))).toBe('counter')
    expect(verificationOptionsFor(CardType.Combo, '2014-02-28', new Date('2026-02-28T00:00:00Z'))).toBe(PHOTO)
  })
})

describe('randomBirthdate', () => {
  it('falls back to 28 February when today is 29 February and the year is not a leap year', () => {
    const leapDay = new Date('2024-02-29T12:00:00Z')
    expect(randomBirthdate(1, 1, leapDay)).toBe('2023-02-28')
    expect(randomBirthdate(4, 4, leapDay)).toBe('2020-02-29')
    expect(randomBirthdate(0, 0, leapDay)).toBe('2024-02-29')
  })

  it('stays within the range, inclusive of both ends', () => {
    const now = new Date('2026-06-15T00:00:00Z')
    const years = new Set(Array.from({ length: 200 }, () => randomBirthdate(2, 4, now).slice(0, 4)))
    expect([...years].sort()).toEqual(['2022', '2023', '2024'])
  })
})

describe('cardExpiryFor', () => {
  it('is five years from today', () => {
    expect(cardExpiryFor(new Date('2026-06-15T23:59:59Z'))).toBe('2031-06-15')
  })

  it('falls back to 28 February when the expiry year is not a leap year', () => {
    expect(cardExpiryFor(new Date('2024-02-29T12:00:00Z'))).toBe('2029-02-28')
    expect(cardExpiryFor(new Date('2023-02-28T12:00:00Z'))).toBe('2028-02-28')
  })
})

describe('freshCsn', () => {
  it('draws again until the serial is free', () => {
    const drawn: string[] = []
    const csn = freshCsn((candidate) => drawn.push(candidate) < 3)
    expect(drawn).toHaveLength(3)
    expect(drawn.at(-1)).toBe(csn)
    expect(csn).toMatch(/^C\d{8}$/)
  })
})

describe('isCsnIssued', () => {
  const identity = (csn: string, supersededSerials?: { csn: string; event: 'Renewal' | 'Replace' }[]): Identity => ({
    id: csn,
    cardType: CardType.Combo,
    csn,
    birthdate: '1990-01-01',
    givenName: 'Casey',
    familyName: 'Doe',
    address: {
      streetAddress: '1 Fake Street',
      locality: 'Victoria',
      region: 'BC',
      postalCode: 'V8W 0A0',
      country: 'CA',
    },
    card: supersededSerials && { supersededSerials },
  })
  const identities = [identity('C00000001'), identity('C00000003', [{ csn: 'C00000002', event: 'Renewal' }])]

  it.each([
    ['a current serial', 'C00000001', true],
    ['a superseded serial', 'C00000002', true],
    ['an unknown serial', 'C00000009', false],
  ])('treats %s as %s', (_name, csn, expected) => {
    expect(isCsnIssued(identities, csn)).toBe(expected)
  })

  it('treats a persona with no serial and no card state as holding nothing', () => {
    expect(isCsnIssued([{ ...identity('x'), csn: undefined }], 'C00000001')).toBe(false)
  })
})
