import { type MobileAppState, MobileAppStatus } from '../../../common/store/client.store.js'
import { CardType, type Identity } from '../../../common/store/identity.store.js'
import { identityClaims } from './id-token-claims.js'

const person = (cardType: CardType, overrides: Partial<Identity> = {}): Identity => ({
  id: 'p',
  cardType,
  birthdate: '2000-01-01',
  givenName: 'Shaggy',
  familyName: 'Rogers',
  address: { streetAddress: '1 Fake Street', locality: 'Victoria', region: 'BC', postalCode: 'V8W 0A0', country: 'CA' },
  ...overrides,
})

const statusDate = new Date('2020-01-02T03:04:05.678Z')
const expiredAt = new Date('2030-06-15T11:59:59.900Z')
const one = { count: 1, limit: 5 }

describe('identityClaims', () => {
  it.each([
    [CardType.Standalone, 'BC Services Card Photo', 'BC Services Card with photo', 3],
    [CardType.Combo, 'BC Services Card Combo', 'BC Services Card with photo', 3],
    [CardType.NonPhoto, 'BC Services Card Non-Photo', 'BC Services Card without photo', 2],
  ])('maps %s to the app card and account types', (cardType, card, account, acr) => {
    expect(identityClaims(person(cardType), statusDate, one)).toMatchObject({
      bcsc_card_type: card,
      bcsc_account_type: account,
      acr,
    })
  })

  it('leaves bcsc_card_type out for a non-BCSC identity', () => {
    const claims = identityClaims(person(CardType.NA), statusDate, one)
    expect(claims).not.toHaveProperty('bcsc_card_type')
    expect(claims).toMatchObject({ bcsc_account_type: 'Other - no BC Services Card', acr: 3 })
  })

  it('leaves given_name out for a mononym', () => {
    const claims = identityClaims(person(CardType.Standalone, { givenName: '', familyName: 'Cher' }), statusDate, one)
    expect(claims).not.toHaveProperty('given_name')
    expect(claims.family_name).toBe('Cher')
  })

  it('floors the status date to whole seconds', () => {
    expect(identityClaims(person(CardType.Standalone), statusDate, one).bcsc_status_date).toBe(1577934245)
  })

  describe('the mobile app state', () => {
    const claimsFor = (mobileApp?: MobileAppState) =>
      identityClaims(person(CardType.Standalone), statusDate, one, mobileApp)
    const unchangedEvent = {
      bcsc_event: 'Authorization',
      bcsc_reason: 'Approved by Agent',
      bcsc_status_date: 1577934245,
    }

    it("gives today's claims when there is no state", () => {
      expect(claimsFor()).toMatchObject(unchangedEvent)
    })

    it('leaves the event alone when suspended', () => {
      expect(claimsFor({ status: MobileAppStatus.Suspended })).toMatchObject(unchangedEvent)
    })

    it('reports the device count and limit it is given', () => {
      expect(identityClaims(person(CardType.Standalone), statusDate, { count: 3, limit: 2 })).toMatchObject({
        bcsc_devices_count: 3,
        bcsc_max_devices: 2,
      })
    })

    it('reports the expire event, with its time floored to seconds, when expired', () => {
      const at = new Date('2030-06-15T11:59:59.900Z')
      expect(
        claimsFor({
          status: MobileAppStatus.Expired,
          expiresAt: expiredAt,
          expiredAt: at,
        })
      ).toMatchObject({
        bcsc_event: 'Expire',
        bcsc_reason: 'Expired by System',
        bcsc_status_date: 1907755199,
      })
    })
  })

  it.each([
    undefined,
    { status: MobileAppStatus.Suspended },
    {
      status: MobileAppStatus.Expired,
      expiresAt: expiredAt,
      expiredAt,
    },
  ])('never carries a null or undefined value, for the state %j', (mobileApp) => {
    for (const cardType of Object.values(CardType)) {
      for (const value of Object.values(identityClaims(person(cardType), statusDate, one, mobileApp))) {
        expect(value).not.toBeNull()
        expect(value).not.toBeUndefined()
      }
    }
  })

  describe('a card renewal or replacement', () => {
    const issued = (type: 'Renewal' | 'Replace', at: Date) =>
      person(CardType.Combo, { card: { issueEvent: { type, at } } })
    const at = new Date('2025-03-04T05:06:07.890Z')

    it.each([
      ['Renewal', 'Renewal', 'Renewed by Card Renew'],
      ['Replace', 'Replace', 'Replaced by Card Replace'],
    ] as const)('reports a %s event with its reason and time in seconds', (type, event, reason) => {
      expect(identityClaims(issued(type, at), statusDate, one)).toMatchObject({
        bcsc_event: event,
        bcsc_reason: reason,
        bcsc_status_date: 1741064767,
      })
    })

    it('reports it when it is at the same instant as the registration', () => {
      expect(identityClaims(issued('Renewal', statusDate), statusDate, one)).toMatchObject({ bcsc_event: 'Renewal' })
    })

    it('reports Authorization for a registration made after the event', () => {
      expect(identityClaims(issued('Renewal', new Date(statusDate.getTime() - 1)), statusDate, one)).toMatchObject({
        bcsc_event: 'Authorization',
        bcsc_reason: 'Approved by Agent',
        bcsc_status_date: 1577934245,
      })
    })

    it('lets an Expire win over the event', () => {
      const mobileApp = { status: MobileAppStatus.Expired, expiresAt: expiredAt, expiredAt }
      expect(identityClaims(issued('Replace', at), statusDate, one, mobileApp)).toMatchObject({
        bcsc_event: 'Expire',
        bcsc_reason: 'Expired by System',
      })
    })

    it('keeps the renewal event for a Suspended app', () => {
      expect(
        identityClaims(issued('Renewal', at), statusDate, one, { status: MobileAppStatus.Suspended })
      ).toMatchObject({
        bcsc_event: 'Renewal',
      })
    })
  })
})
