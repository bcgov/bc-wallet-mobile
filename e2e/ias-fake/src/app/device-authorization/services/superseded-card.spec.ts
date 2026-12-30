import { CardType, type Identity } from '../../../common/store/identity.store.js'
import { supersededCardError } from './superseded-card.js'

const holder = (card?: Identity['card'], birthdate = '1990-01-01'): Identity => ({
  id: 'p',
  cardType: CardType.Combo,
  csn: 'C00000003',
  birthdate,
  givenName: 'Casey',
  familyName: 'Doe',
  address: { streetAddress: '1 Fake Street', locality: 'Victoria', region: 'BC', postalCode: 'V8W 0A0', country: 'CA' },
  card,
})

const CHAIN = holder({
  supersededSerials: [
    { csn: 'C00000001', event: 'Replace' },
    { csn: 'C00000002', event: 'Renewal' },
  ],
})

describe('supersededCardError', () => {
  it.each([
    ['C00000001', 'card_replaced'],
    ['C00000002', 'card_renewed'],
  ])('answers the serial %s with %s', (csn, description) => {
    expect(supersededCardError([CHAIN], { csn, birthDate: '1990-01-01' })).toEqual({
      error: 'invalid_request',
      error_description: description,
    })
  })

  it('answers each of two personas with its own event', () => {
    const other = { ...holder({ supersededSerials: [{ csn: 'C00000009', event: 'Renewal' }] }), id: 'q' }
    const identities = [CHAIN, other]
    expect(supersededCardError(identities, { csn: 'C00000001', birthDate: '1990-01-01' })?.error_description).toBe(
      'card_replaced'
    )
    expect(supersededCardError(identities, { csn: 'C00000009', birthDate: '1990-01-01' })?.error_description).toBe(
      'card_renewed'
    )
  })

  it.each([
    ['a wrong birthdate', 'C00000001', '1991-01-01'],
    ['an unknown serial', 'C00000099', '1990-01-01'],
    ['the current serial', 'C00000003', '1990-01-01'],
  ])('gives nothing for %s', (_name, csn, birthDate) => {
    expect(supersededCardError([CHAIN], { csn, birthDate })).toBeUndefined()
  })

  it('gives nothing for a persona with no card state or no superseded serials', () => {
    expect(
      supersededCardError([holder(), holder({ expiry: '2031-01-01' })], { csn: 'C00000001', birthDate: '1990-01-01' })
    ).toBeUndefined()
  })
})
