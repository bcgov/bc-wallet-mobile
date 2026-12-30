import { Test } from '@nestjs/testing'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { DeviceRegistrationsModule } from '../../device-registrations/device-registrations.module.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import { MobileAppService } from './mobile-app.service.js'

const now = new Date('2030-06-15T12:00:00Z')
const REASON = { reason: 'REM123' }

describe('MobileAppService', () => {
  let service: MobileAppService
  let clients: ClientStore
  let deviceCodes: DeviceCodeStore

  const client = (clientId: string): ClientRegistration => ({
    clientId,
    registrationAccessToken: `rat-${clientId}`,
    metadata: {},
    jwks: { keys: [] },
    createdAt: new Date('2020-01-02T03:04:05Z'),
  })

  const register = (clientId: string, userCode: string, status = DeviceCodeStatus.Approved) => {
    clients.save(client(clientId))
    deviceCodes.save({
      deviceCode: `dc-${clientId}-${userCode}`,
      userCode,
      clientId,
      status,
      expiresAt: new Date(now.getTime() + 60_000),
    })
  }

  const statusOf = (fn: () => unknown): number | undefined => {
    try {
      fn()
    } catch (error) {
      if (error instanceof EmptyBodyException) return error.status
      throw error
    }
    return undefined
  }

  const toggle = (usercode = 'ABCDEFGH') => service.toggleStatus(usercode, REASON)
  const expire = (expiryDate: string, usercode = 'ABCDEFGH') => service.setExpiry(usercode, { expiryDate }, now)
  const mobileApp = (clientId = 'client-a') => clients.get(clientId)?.mobileApp

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, DeviceRegistrationsModule],
      providers: [MobileAppService],
    }).compile()
    service = moduleRef.get(MobileAppService)
    clients = moduleRef.get(ClientStore)
    deviceCodes = moduleRef.get(DeviceCodeStore)
    register('client-a', 'ABCDEFGH')
  })

  describe('toggleStatus', () => {
    it('suspends an app with no state, and unsuspends it', () => {
      toggle()
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Suspended })
      toggle()
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Activated })
    })

    it('keeps the expiry there and back', () => {
      expire('2030-06-15T12:30:00Z')
      toggle()
      toggle()
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Activated, expiresAt: new Date('2030-06-15T12:30:00Z') })
    })

    it('resolves a dashed lower-case usercode, and accepts a padded reason', () => {
      service.toggleStatus('abcd-efgh', { reason: ' REM123 ' })
      expect(mobileApp()?.status).toBe(MobileAppStatus.Suspended)
    })

    it('accepts a completed registration, and the state belongs to the client', () => {
      register('client-a', 'NEWERCDE')
      deviceCodes.save({
        ...(deviceCodes.getByUserCode('ABCDEFGH') as NonNullable<ReturnType<DeviceCodeStore['getByUserCode']>>),
        status: DeviceCodeStatus.Completed,
      })
      toggle()
      expect(mobileApp()?.status).toBe(MobileAppStatus.Suspended)
      toggle('NEWERCDE')
      expect(mobileApp()?.status).toBe(MobileAppStatus.Activated)
    })

    it('refuses an expired app', () => {
      expire('2030-06-15T11:00:00Z')
      expect(statusOf(() => toggle())).toBe(400)
      expect(mobileApp()?.status).toBe(MobileAppStatus.Expired)
    })

    it('validates the body before it looks the usercode up', () => {
      expect(() => service.toggleStatus('NOPE', {})).toThrow(/reason/)
    })

    it.each([
      ['an unknown usercode', 'NOPE'],
      ['a blank usercode', ' '],
    ])('refuses %s and writes nothing', (_name, usercode) => {
      expect(statusOf(() => toggle(usercode))).toBe(400)
      expect(mobileApp()).toBeUndefined()
    })
  })

  describe('setExpiry', () => {
    it('expires the app when the date is one second before now, stamping the expiry with now', () => {
      expect(expire('2030-06-15T11:59:59Z')).toEqual({ expiryDate: '2030-06-15T11:59:59Z' })
      expect(mobileApp()).toEqual({
        status: MobileAppStatus.Expired,
        expiresAt: new Date('2030-06-15T11:59:59Z'),
        expiredAt: now,
      })
    })

    it('leaves the app activated when the date is now or later, with no expired time', () => {
      expire('2030-06-15T12:00:00Z')
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Activated, expiresAt: now })
      expire('2031-01-01T00:00:00Z')
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Activated, expiresAt: new Date('2031-01-01T00:00:00Z') })
    })

    it('echoes the string as sent, keeps an offset, writes a zero offset as Z, and stores the right instant', () => {
      expect(expire('2030-06-15T04:30:00-08:00').expiryDate).toBe('2030-06-15T04:30:00-08:00')
      expect(mobileApp()?.expiresAt).toEqual(new Date('2030-06-15T12:30:00Z'))
      expect(expire('2030-06-15T12:30:00+00:00').expiryDate).toBe('2030-06-15T12:30:00Z')
      expect(expire('2030-06-15T12:30:00-00:00').expiryDate).toBe('2030-06-15T12:30:00Z')
      expect(expire('2030-06-16T02:00:00+14:00').expiryDate).toBe('2030-06-16T02:00:00+14:00')
      expect(mobileApp()?.expiresAt).toEqual(new Date('2030-06-15T12:00:00Z'))
    })

    it.each([
      ['a date only', '2030-06-15'],
      ['no offset', '2030-06-15T12:00:00'],
      ['fractional seconds', '2030-06-15T12:00:00.000Z'],
      ['an impossible month', '2030-13-15T12:00:00Z'],
      ['February 30', '2030-02-30T12:00:00Z'],
      ['year 0', '0000-01-01T00:00:00Z'],
      ['hour 24', '2030-06-15T24:00:00Z'],
      ['minute 60', '2030-06-15T12:60:00Z'],
      ['second 60', '2030-06-15T12:00:60Z'],
      ['an offset past 18:00', '2030-06-15T12:00:00+18:01'],
      ['an offset minute of 60', '2030-06-15T12:00:00+05:60'],
      ['lower-case z', '2030-06-15T12:00:00z'],
      ['padding', ' 2030-06-15T12:00:00Z'],
    ])('refuses %s with a 400 and writes nothing', (_name, expiryDate) => {
      expect(() => expire(expiryDate)).toThrow(/expiryDate/)
      expect(mobileApp()).toBeUndefined()
    })

    it.each([undefined, null, 5, {}, ['2030-06-15T12:00:00Z']])('refuses an expiryDate of %j', (expiryDate) => {
      expect(() => service.setExpiry('ABCDEFGH', { expiryDate }, now)).toThrow(/expiryDate/)
    })

    it('accepts the bounds: an 18:00 offset and a leap day', () => {
      expect(expire('2032-02-29T12:00:00+18:00').expiryDate).toBe('2032-02-29T12:00:00+18:00')
      expect(mobileApp()?.expiresAt).toEqual(new Date('2032-02-28T18:00:00Z'))
    })

    it('refuses a suspended or already expired app', () => {
      toggle()
      expect(statusOf(() => expire('2031-01-01T00:00:00Z'))).toBe(400)
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Suspended })
      toggle()
      expire('2030-01-01T00:00:00Z')
      expect(statusOf(() => expire('2031-01-01T00:00:00Z'))).toBe(400)
      expect(mobileApp()?.status).toBe(MobileAppStatus.Expired)
    })

    it('validates the body before it looks the usercode up', () => {
      expect(() => service.setExpiry('NOPE', {}, now)).toThrow(/expiryDate/)
    })
  })

  describe.each([
    ['toggleStatus', (usercode: string) => toggle(usercode)],
    ['setExpiry', (usercode: string) => expire('2031-01-01T00:00:00Z', usercode)],
  ])('%s refuses what is not a mobile app', (_name, call) => {
    it.each([
      ['an unknown usercode', () => call('NOPE')],
      ['a pending registration', () => call('PENDINGX')],
      ['a declined registration', () => call('DENIEDXX')],
      ['a registration of an unregistered client', () => call('GHOSTXXX')],
    ])('answers 400 for %s and writes nothing', (_label, attempt) => {
      register('client-p', 'PENDINGX', DeviceCodeStatus.Pending)
      register('client-d', 'DENIEDXX', DeviceCodeStatus.Denied)
      deviceCodes.save({
        deviceCode: 'dc-ghost',
        userCode: 'GHOSTXXX',
        clientId: 'client-ghost',
        status: DeviceCodeStatus.Approved,
        expiresAt: new Date(now.getTime() + 60_000),
      })
      const before = structuredClone(clients.list())

      expect(statusOf(attempt)).toBe(400)
      expect(clients.list()).toEqual(before)
    })
  })

  it('leaves another client untouched', () => {
    register('client-b', 'BBBBBBBB')
    toggle()
    expire('2020-01-01T00:00:00Z', 'BBBBBBBB')
    expect(mobileApp('client-a')).toEqual({ status: MobileAppStatus.Suspended })
    expect(mobileApp('client-b')?.status).toBe(MobileAppStatus.Expired)
    register('client-c', 'CCCCCCCC')
    expect(mobileApp('client-c')).toBeUndefined()
  })

  describe('suspendedAppsOf', () => {
    const suspend = (clientId: string) => {
      const registered = clients.get(clientId)!
      clients.save({ ...registered, mobileApp: { status: MobileAppStatus.Suspended } })
    }
    const approveFor = (clientId: string, userCode: string, identityId: string) =>
      deviceCodes.save({
        deviceCode: `dc-${userCode}`,
        userCode,
        clientId,
        identityId,
        status: DeviceCodeStatus.Approved,
        expiresAt: new Date(now.getTime() + 60_000),
      })

    it('finds a Suspended client whose newest approved registration is for the identity', () => {
      approveFor('client-a', 'AAAAAAAA', 'p1')
      suspend('client-a')
      expect(service.suspendedAppsOf('p1').map((c) => c.clientId)).toEqual(['client-a'])
      expect(service.suspendedAppsOf('p2')).toEqual([])
    })

    it('leaves out an Activated, Expired or never-toggled client', () => {
      approveFor('client-a', 'AAAAAAAA', 'p1')
      expect(service.suspendedAppsOf('p1')).toEqual([])
      clients.save({ ...clients.get('client-a')!, mobileApp: { status: MobileAppStatus.Expired } })
      expect(service.suspendedAppsOf('p1')).toEqual([])
    })
  })

  describe('activate', () => {
    it('makes a Suspended app Activated and keeps its expiry', () => {
      const expiresAt = new Date(now.getTime() + 1000)
      clients.save({ ...clients.get('client-a')!, mobileApp: { status: MobileAppStatus.Suspended, expiresAt } })
      service.activate(clients.get('client-a')!)
      expect(mobileApp()).toEqual({ status: MobileAppStatus.Activated, expiresAt })
    })
  })
})
