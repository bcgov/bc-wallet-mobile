import { Test } from '@nestjs/testing'
import { randomInt } from 'node:crypto'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { CardStatus, CardType, type Identity, IdentityStore } from '../../../common/store/identity.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { DeviceRegistrationsModule } from '../../device-registrations/device-registrations.module.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import { CardService } from './card.service.js'
import { MobileAppService } from './mobile-app.service.js'

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, randomInt: vi.fn(actual.randomInt) }
})

const now = new Date('2030-06-15T12:00:00Z')
const USERCODE = 'ABCDEFGH'
const EXPIRY = '2031-01-31'
const ADDRESS = {
  streetAddress: '1 Fake Street',
  locality: 'Victoria',
  region: 'BC',
  postalCode: 'V8W 0A0',
  country: 'CA',
}
const PERSON: Identity = {
  id: 'p',
  cardType: CardType.Combo,
  csn: 'C00000001',
  birthdate: '1990-01-01',
  givenName: 'Casey',
  familyName: 'Doe',
  middleNames: 'Lee Ann',
  gender: 'F',
  address: ADDRESS,
  card: { expiry: EXPIRY, printedAddress: ADDRESS, printedGivenNames: ['Lee', 'Ann'] },
}

describe('CardService', () => {
  let service: CardService
  let identities: IdentityStore
  let deviceCodes: DeviceCodeStore
  let clients: ClientStore

  const statusOf = (fn: () => unknown): number | undefined => {
    try {
      fn()
    } catch (error) {
      if (error instanceof EmptyBodyException) return error.status
      throw error
    }
    return undefined
  }

  const person = () => identities.get('p') as Identity
  const withCard = (card: Identity['card']) => identities.save({ ...PERSON, card: { ...PERSON.card, ...card } })
  const change = (cardEventType: string) => service.changeStatus(USERCODE, { cardEventType })
  const renew = (cardExpiryDate: string, extra: object = {}) =>
    service.renew(USERCODE, { cardExpiryDate, ...extra }, now)

  const register = (clientId: string, userCode: string, identityId = 'p', status = DeviceCodeStatus.Approved) => {
    const registration: ClientRegistration = {
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date('2020-01-02T03:04:05Z'),
    }
    clients.save(registration)
    deviceCodes.save({
      deviceCode: `dc-${userCode}`,
      userCode,
      clientId,
      identityId,
      status,
      expiresAt: new Date(now.getTime() + 60_000),
    })
  }

  afterEach(() => {
    vi.mocked(randomInt).mockReset()
  })

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, DeviceRegistrationsModule],
      providers: [CardService, MobileAppService],
    }).compile()
    service = moduleRef.get(CardService)
    identities = moduleRef.get(IdentityStore)
    deviceCodes = moduleRef.get(DeviceCodeStore)
    clients = moduleRef.get(ClientStore)
    identities.save(structuredClone(PERSON))
    register('client-a', USERCODE)
  })

  describe('changeStatus', () => {
    it.each([
      [undefined, 'SUSPEND', CardStatus.Suspended],
      [CardStatus.Activated, 'SUSPEND', CardStatus.Suspended],
      [CardStatus.Activated, 'CANCEL', CardStatus.Deactivated],
      [CardStatus.Suspended, 'UNSUSPEND', CardStatus.Activated],
      [CardStatus.Suspended, 'CANCEL', CardStatus.Deactivated],
    ])('moves a %s card to %s on %s', (from, event, to) => {
      withCard({ status: from })
      change(event)
      expect(person().card?.status).toBe(to)
    })

    it.each([
      [undefined, 'UNSUSPEND'],
      [CardStatus.Activated, 'UNSUSPEND'],
      [CardStatus.Suspended, 'SUSPEND'],
      [CardStatus.Deactivated, 'SUSPEND'],
      [CardStatus.Deactivated, 'UNSUSPEND'],
      [CardStatus.Deactivated, 'CANCEL'],
    ])('refuses %s with %s, leaving the persona as it was', (from, event) => {
      withCard({ status: from })
      const before = structuredClone(person())
      expect(statusOf(() => change(event))).toBe(400)
      expect(person()).toEqual(before)
    })

    it('keeps the rest of the card and changes no client', () => {
      change('SUSPEND')
      expect(person().card).toEqual({ ...PERSON.card, status: CardStatus.Suspended })
      expect(clients.get('client-a')?.mobileApp).toBeUndefined()
    })

    it.each([
      ['an unknown usercode', 'NOSUCHCODE'],
      ['a blank usercode', ' '],
    ])('refuses %s', (_name, usercode) => {
      expect(statusOf(() => service.changeStatus(usercode, { cardEventType: 'SUSPEND' }))).toBe(400)
    })

    it('resolves a dashed lower-case usercode and a pending, declined or completed registration', () => {
      for (const status of [DeviceCodeStatus.Pending, DeviceCodeStatus.Denied, DeviceCodeStatus.Completed]) {
        deviceCodes.save({ ...deviceCodes.getByUserCode(USERCODE)!, status })
        withCard({ status: CardStatus.Activated })
        service.changeStatus('abcd-efgh', { cardEventType: 'SUSPEND' })
        expect(person().card?.status).toBe(CardStatus.Suspended)
      }
    })

    it('refuses a code with no identity and an identity with no serial', () => {
      deviceCodes.save({ ...deviceCodes.getByUserCode(USERCODE)!, identityId: undefined })
      expect(statusOf(() => change('SUSPEND'))).toBe(400)
      identities.save({ ...PERSON, id: 'na', csn: undefined })
      register('client-b', 'BBBBBBBB', 'na')
      expect(statusOf(() => service.changeStatus('BBBBBBBB', { cardEventType: 'SUSPEND' }))).toBe(400)
    })

    it('answers an invalid body before an unknown usercode', () => {
      expect(() => service.changeStatus('NOSUCHCODE', {})).toThrow(/cardEventType/)
    })
  })

  describe('renew', () => {
    it('renews with a later expiry: a fresh serial, the expiry, an Activated card and the event', () => {
      const result = renew('2035-06-15')
      expect(result.registrationProcessType).toBe('RENEW_SERVICES_CARD')
      expect(result.csn).toMatch(/^C\d{8}$/)
      expect(result.csn).not.toBe(PERSON.csn)
      expect(person().csn).toBe(result.csn)
      expect(person().card).toMatchObject({
        status: CardStatus.Activated,
        expiry: '2035-06-15',
        issueEvent: { type: 'Renewal', at: now },
      })
    })

    it('replaces when the date is the stored expiry of an Activated card', () => {
      expect(renew(EXPIRY).registrationProcessType).toBe('REPLACE_SERVICES_CARD')
      expect(person().card?.issueEvent).toEqual({ type: 'Replace', at: now })
      expect(person().card?.expiry).toBe(EXPIRY)
    })

    it('replaces with the stored expiry even when it has passed', () => {
      withCard({ expiry: '2029-01-01' })
      expect(renew('2029-01-01').registrationProcessType).toBe('REPLACE_SERVICES_CARD')
    })

    it('renews a Deactivated card, with the stored expiry too, and activates it', () => {
      withCard({ status: CardStatus.Deactivated })
      expect(renew(EXPIRY).registrationProcessType).toBe('RENEW_SERVICES_CARD')
      expect(person().card?.status).toBe(CardStatus.Activated)
    })

    it.each([
      ['today', '2030-06-15'],
      ['a past date', '2030-06-14'],
      ['a future date that is not after the expiry', '2030-12-31'],
      ['a future date before the expiry', '2030-07-01'],
    ])('refuses %s', (_name, date) => {
      const before = structuredClone(person())
      expect(statusOf(() => renew(date))).toBe(400)
      expect(person()).toEqual(before)
    })

    it('refuses a Suspended card, even with the stored expiry', () => {
      withCard({ status: CardStatus.Suspended })
      expect(statusOf(() => renew(EXPIRY))).toBe(400)
      expect(statusOf(() => renew('2035-01-01'))).toBe(400)
    })

    it('has no expiry to equal for a persona without one: a date after today renews, any other is refused', () => {
      identities.save({ ...PERSON, card: undefined })
      expect(statusOf(() => renew('2030-06-15'))).toBe(400)
      expect(renew('2030-06-16').registrationProcessType).toBe('RENEW_SERVICES_CARD')
    })

    it('replaces the names, gender, printed address and account address that were sent', () => {
      renew('2035-06-15', {
        surname: 'Roe',
        givenName1: 'Dana',
        gender: 'X',
        cardAddressLine1: '2 New St',
        postalCode: 'V9V 9V9',
      })
      expect(person()).toMatchObject({
        familyName: 'Roe',
        givenName: 'Dana',
        gender: 'X',
        middleNames: 'Lee Ann',
        address: { ...ADDRESS, streetAddress: '2 New St', postalCode: 'V9V 9V9' },
      })
      expect(person().card?.printedAddress).toEqual(person().address)
    })

    it('replaces one given-name slot and rejoins the pair', () => {
      renew('2035-06-15', { givenName3: 'Rae' })
      expect(person().middleNames).toBe('Lee Rae')
      expect(person().card?.printedGivenNames).toEqual(['Lee', 'Rae'])
    })

    it('reads a persona without the pair as having its whole middle names as the second name', () => {
      identities.save({ ...PERSON, card: { expiry: EXPIRY } })
      renew('2035-06-15', { givenName3: 'Rae' })
      expect(person().middleNames).toBe('Lee Ann Rae')
    })

    it('puts the printed address back over an address update, and keeps omitted fields', () => {
      service.updateAddress(PERSON.csn!, validAddress({ cardAddressLine1: '9 Moved Rd', city: 'KELOWNA' }))
      expect(person().address.streetAddress).toBe('9 Moved Rd')
      renew('2035-06-15', { postalCode: 'V1V 1V1' })
      expect(person().address).toEqual({ ...ADDRESS, postalCode: 'V1V 1V1' })
    })

    it('reactivates the Suspended app of this identity only, leaving Expired and other apps alone', () => {
      register('suspended', 'SUSPENDA')
      register('expired', 'EXPIREDA')
      register('other', 'OTHERAAA', 'someone-else')
      const expiredState = { status: MobileAppStatus.Expired, expiredAt: now, expiresAt: now }
      clients.save({ ...clients.get('suspended')!, mobileApp: { status: MobileAppStatus.Suspended, expiresAt: now } })
      clients.save({ ...clients.get('expired')!, mobileApp: expiredState })
      clients.save({ ...clients.get('other')!, mobileApp: { status: MobileAppStatus.Suspended } })

      renew('2035-06-15')

      expect(clients.get('suspended')?.mobileApp).toEqual({ status: MobileAppStatus.Activated, expiresAt: now })
      expect(clients.get('expired')?.mobileApp).toEqual(expiredState)
      expect(clients.get('other')?.mobileApp).toEqual({ status: MobileAppStatus.Suspended })
    })

    it('writes nothing when the body is invalid, the lookup misses or the date is refused', () => {
      const before = structuredClone(identities.list())
      expect(() => service.renew(USERCODE, { cardExpiryDate: 5 }, now)).toThrow(/cardExpiryDate/)
      expect(statusOf(() => service.renew(USERCODE, {}, now))).toBe(400)
      expect(statusOf(() => service.renew('NOSUCHCODE', { cardExpiryDate: '2035-01-01' }, now))).toBe(400)
      expect(statusOf(() => renew('2030-06-15'))).toBe(400)
      expect(identities.list()).toEqual(before)
    })

    it('records the outgoing serial with the event of the card that replaced it', () => {
      renew('2035-06-15')
      expect(person().card?.supersededSerials).toEqual([{ csn: PERSON.csn, event: 'Renewal' }])
    })

    it('records a replacement as Replace', () => {
      renew(EXPIRY)
      expect(person().card?.supersededSerials).toEqual([{ csn: PERSON.csn, event: 'Replace' }])
    })

    it('keeps the first entry through a second renewal', () => {
      const first = renew('2035-06-15').csn
      renew('2040-06-15')
      expect(person().card?.supersededSerials).toEqual([
        { csn: PERSON.csn, event: 'Renewal' },
        { csn: first, event: 'Renewal' },
      ])
    })

    it('keeps the list through a status change and an address update', () => {
      const { csn } = renew('2035-06-15')
      change('SUSPEND')
      service.updateAddress(csn, validAddress())
      expect(person().card?.supersededSerials).toEqual([{ csn: PERSON.csn, event: 'Renewal' }])
    })

    it('draws again past a serial another persona retired, so it is never reissued', () => {
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 7)
        .mockImplementationOnce(() => 8)
      identities.save({
        ...PERSON,
        id: 'q',
        csn: 'C00000010',
        birthdate: '1985-05-05',
        card: { supersededSerials: [{ csn: 'C00000007', event: 'Renewal' }] },
      })

      expect(renew('2035-06-15').csn).toBe('C00000008')
      expect(identities.getByCsn('C00000007')).toBeUndefined()
    })

    it('draws again past its own current serial, so it is not reissued', () => {
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 1)
        .mockImplementationOnce(() => 8)
      expect(renew('2035-06-15').csn).toBe('C00000008')
      expect(identities.getByCsn(PERSON.csn!)).toBeUndefined()
    })

    it('keeps the usercode working for the new serial', () => {
      renew('2035-06-15')
      change('SUSPEND')
      expect(person().card?.status).toBe(CardStatus.Suspended)
    })
  })

  describe('updateAddress', () => {
    it('writes the trimmed address fields, keeps the country and the printed address, and answers Received', () => {
      const result = service.updateAddress(' c00000001 ', {
        ...validAddress(),
        cardAddressLine1: ' 5 Main St ',
        cardAddressLine2: 'dropped',
        cardAddressEffectiveDate: '2099-01-01',
      })
      expect(result).toEqual({
        csn: 'C00000001',
        incomingAddressUpdateId: expect.any(Number) as number,
        status: 'Received',
      })
      expect(Number.isSafeInteger(result.incomingAddressUpdateId)).toBe(true)
      expect(result.incomingAddressUpdateId).toBeGreaterThan(0)
      expect(result.incomingAddressUpdateId).toBeLessThan(2 ** 31)
      expect(person().address).toEqual({
        streetAddress: '5 Main St',
        locality: 'KELOWNA',
        region: 'BC',
        postalCode: 'V1V 1V1',
        country: 'CA',
      })
      expect(person().card?.printedAddress).toEqual(ADDRESS)
    })

    it('keeps the replaced address as the printed one for a persona that has none', () => {
      identities.save({ ...PERSON, card: undefined })
      service.updateAddress(PERSON.csn!, validAddress())
      expect(person().card?.printedAddress).toEqual(ADDRESS)
    })

    it('refuses an unknown or superseded serial, and a blank one', () => {
      renew('2035-06-15')
      expect(statusOf(() => service.updateAddress(PERSON.csn!, validAddress()))).toBe(400)
      expect(statusOf(() => service.updateAddress('  ', validAddress()))).toBe(400)
    })

    it.each([CardStatus.Suspended, CardStatus.Deactivated])('applies to a %s card', (status) => {
      withCard({ status })
      service.updateAddress(PERSON.csn!, validAddress())
      expect(person().address.locality).toBe('KELOWNA')
    })

    it('validates the body before the lookup', () => {
      expect(() => service.updateAddress('NOSUCHCSN', {})).toThrow(/cardAddressLine1/)
    })
  })
})

function validAddress(overrides: object = {}) {
  return { cardAddressLine1: '5 Main St', city: 'KELOWNA', province: 'BC', postalCode: 'V1V 1V1', ...overrides }
}
