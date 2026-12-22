import { Test } from '@nestjs/testing'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import {
  DeviceCodeRecord,
  DeviceCodeStatus,
  DeviceCodeStore,
  VerificationRecord,
  VerificationStatus,
} from '../../../common/store/device-code.store.js'
import { CardType, type Identity } from '../../../common/store/identity.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { DeviceRegistrationsModule } from '../device-registrations.module.js'
import { DeviceRegistrationsService } from './device-registrations.service.js'

const NOW = new Date('2030-06-15T12:00:00Z')
const LATER = new Date(NOW.getTime() + 60_000)

describe('DeviceRegistrationsService', () => {
  let service: DeviceRegistrationsService
  let clients: ClientStore
  let deviceCodes: DeviceCodeStore
  let sequence = 0

  const register = (clientId: string, mobileApp?: ClientRegistration['mobileApp']) =>
    clients.save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(0),
      mobileApp,
    })

  const code = (
    clientId: string,
    status: DeviceCodeStatus,
    identityId?: string,
    extra: Partial<DeviceCodeRecord> = {}
  ): DeviceCodeRecord => {
    sequence += 1
    const record = {
      deviceCode: `dc-${sequence}`,
      userCode: `UC${sequence}`,
      clientId,
      status,
      identityId,
      expiresAt: LATER,
    }
    deviceCodes.save({ ...record, ...extra })
    return { ...record, ...extra }
  }

  const identity = (id: string, verifiedEmail?: string): Identity => ({
    id,
    cardType: CardType.Combo,
    csn: 'C00000001',
    birthdate: '1990-01-01',
    givenName: 'Casey',
    familyName: 'Doe',
    gender: 'F',
    address: {
      streetAddress: '1 Fake Street',
      locality: 'Victoria',
      region: 'BC',
      postalCode: 'V8W 0A0',
      country: 'CA',
    },
    verifiedEmail,
  })

  const idsOf = (clientsOf: ClientRegistration[]) => clientsOf.map((client) => client.clientId)

  beforeEach(async () => {
    sequence = 0
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, DeviceRegistrationsModule],
    }).compile()
    service = moduleRef.get(DeviceRegistrationsService)
    clients = moduleRef.get(ClientStore)
    deviceCodes = moduleRef.get(DeviceCodeStore)
  })

  describe('a lapsed app', () => {
    const expiresAt = new Date('2030-01-01T00:00:00Z')
    const before = new Date(expiresAt.getTime() - 1)

    beforeEach(() => {
      register('lapsing', { status: MobileAppStatus.Activated, expiresAt })
      register('open-ended')
      code('lapsing', DeviceCodeStatus.Completed, 'p1')
      code('open-ended', DeviceCodeStatus.Completed, 'p1')
    })

    it('reads Activated one millisecond before its expiry', () => {
      expect(service.effectiveStatus(clients.get('lapsing')!, before)).toBe(MobileAppStatus.Activated)
      expect(service.isActivated('lapsing', before)).toBe(true)
    })

    it('reads Expired exactly at its expiry, and stays in the identity devices', () => {
      expect(service.effectiveStatus(clients.get('lapsing')!, expiresAt)).toBe(MobileAppStatus.Expired)
      expect(service.isActivated('lapsing', expiresAt)).toBe(false)
      expect(service.effectiveStatus(clients.get('open-ended')!, expiresAt)).toBe(MobileAppStatus.Activated)
      expect(idsOf(service.devicesOf('p1'))).toEqual(['lapsing', 'open-ended'])
    })

    it('keeps an app that lapsed in the real past in the identity devices, as Expired', () => {
      const longGone = new Date('2020-01-01T00:00:00Z')
      register('long-gone', { status: MobileAppStatus.Activated, expiresAt: longGone })
      code('long-gone', DeviceCodeStatus.Completed, 'p1')
      const now = new Date()
      expect(service.effectiveStatus(clients.get('long-gone')!, now)).toBe(MobileAppStatus.Expired)
      expect(service.effectiveStatus(clients.get('open-ended')!, now)).toBe(MobileAppStatus.Activated)
      expect(idsOf(service.devicesOf('p1'))).toEqual(['lapsing', 'open-ended', 'long-gone'])
    })

    it('counts an unregistered client as not Activated', () => {
      expect(service.isActivated('nobody', before)).toBe(false)
    })
  })

  describe('identityIdOf and devicesOf', () => {
    it('keeps the enrolled identity when a newer Approved or Completed code has none, as a transfer code does', () => {
      register('a')
      code('a', DeviceCodeStatus.Completed, 'p1')
      code('a', DeviceCodeStatus.Approved)
      code('a', DeviceCodeStatus.Completed)
      expect(service.identityIdOf('a')).toBe('p1')
      expect(idsOf(service.devicesOf('p1'))).toEqual(['a'])
    })

    it('gives no identity to a client whose only registered code has none', () => {
      register('a')
      register('b')
      code('a', DeviceCodeStatus.Approved)
      code('b', DeviceCodeStatus.Completed, 'p1')
      expect(service.identityIdOf('a')).toBeUndefined()
      expect(idsOf(service.devicesOf('p1'))).toEqual(['b'])
    })

    it('moves no device for a later Pending or Denied code, and gives a Pending-only client no identity', () => {
      register('a')
      register('pending-only')
      code('a', DeviceCodeStatus.Approved, 'p1')
      code('a', DeviceCodeStatus.Pending, 'p2')
      code('a', DeviceCodeStatus.Denied, 'p3')
      code('pending-only', DeviceCodeStatus.Pending, 'p1')
      expect(service.identityIdOf('a')).toBe('p1')
      expect(service.identityIdOf('pending-only')).toBeUndefined()
      expect(idsOf(service.devicesOf('p1'))).toEqual(['a'])
      expect(service.devicesOf('p2')).toEqual([])
      expect(service.devicesOf('p3')).toEqual([])
    })

    it('moves a device transferred between identities and leaves its sibling', () => {
      register('a')
      register('sibling')
      code('a', DeviceCodeStatus.Approved, 'p1')
      code('sibling', DeviceCodeStatus.Approved, 'p1')
      expect(idsOf(service.devicesOf('p1'))).toEqual(['a', 'sibling'])

      code('a', DeviceCodeStatus.Approved, 'p2')
      expect(service.identityIdOf('a')).toBe('p2')
      expect(idsOf(service.devicesOf('p1'))).toEqual(['sibling'])
      expect(idsOf(service.devicesOf('p2'))).toEqual(['a'])
    })

    it('goes by the newest Approved or Completed code, skipping a later Pending one', () => {
      register('a')
      code('a', DeviceCodeStatus.Approved, 'p1')
      code('a', DeviceCodeStatus.Completed, 'p2')
      code('a', DeviceCodeStatus.Pending, 'p1')
      expect(service.identityIdOf('a')).toBe('p2')
      expect(service.devicesOf('p1')).toEqual([])
      expect(idsOf(service.devicesOf('p2'))).toEqual(['a'])
    })

    it('lists clients in store order whatever their app status, and ignores codes of an unregistered client', () => {
      register('b', { status: MobileAppStatus.Suspended })
      register('a')
      code('a', DeviceCodeStatus.Approved, 'p1')
      code('b', DeviceCodeStatus.Approved, 'p1')
      code('ghost', DeviceCodeStatus.Approved, 'p1')
      expect(idsOf(service.devicesOf('p1'))).toEqual(['b', 'a'])
      expect(service.identityIdOf('ghost')).toBe('p1')
    })
  })

  const stored = (record: DeviceCodeRecord) => deviceCodes.get(record.deviceCode)

  const submission = (status: VerificationStatus): VerificationRecord => ({
    id: 'verification-1',
    status,
    uploadUris: ['u1'],
  })

  describe('decidableCode', () => {
    it.each([DeviceCodeStatus.Pending, DeviceCodeStatus.Approved, DeviceCodeStatus.Denied])(
      'gives a %s code by its usercode',
      (status) => {
        const record = code('a', status)
        expect(service.decidableCode(record.userCode)).toEqual(record)
      }
    )

    it('gives an expired Pending code', () => {
      const expired = code('a', DeviceCodeStatus.Pending, undefined, { expiresAt: new Date(0) })
      expect(service.decidableCode(expired.userCode)).toEqual(expired)
    })

    it('gives nothing for an unknown usercode', () => {
      code('a', DeviceCodeStatus.Pending)
      expect(service.decidableCode('NOSUCHCODE')).toBeUndefined()
    })

    it('gives nothing for a Completed registration, so it cannot be decided', () => {
      const completed = code('a', DeviceCodeStatus.Completed, 'p1')
      expect(service.decidableCode(completed.userCode)).toBeUndefined()
      expect(stored(completed)).toEqual(completed)
    })

    it('gives nothing once completeNewest has completed an Approved code', () => {
      const approved = code('a', DeviceCodeStatus.Approved, 'p1')
      service.completeNewest('a')
      expect(service.decidableCode(approved.userCode)).toBeUndefined()
      expect(stored(approved)).toEqual({ ...approved, status: DeviceCodeStatus.Completed })
    })
  })

  describe('approve', () => {
    it('approves a Denied code and removes its message, keeping the rest and replacing the record', () => {
      const denied = code('a', DeviceCodeStatus.Denied, 'p1', {
        userMessage: 'Counter said no',
        verifications: [submission(VerificationStatus.Pending)],
      })
      const before = stored(denied)

      service.approve(before!)

      expect(stored(denied)).not.toHaveProperty('userMessage')
      expect(stored(denied)).toEqual({
        deviceCode: denied.deviceCode,
        userCode: denied.userCode,
        clientId: 'a',
        status: DeviceCodeStatus.Approved,
        identityId: 'p1',
        expiresAt: LATER,
        verifications: [submission(VerificationStatus.Pending)],
      })
      expect(stored(denied)).not.toBe(before)
      expect(before).toEqual(denied)
    })

    it("writes a caller's changed submissions in the same record", () => {
      const pending = code('a', DeviceCodeStatus.Pending, 'p1', {
        verifications: [submission(VerificationStatus.Pending)],
      })

      service.approve({ ...pending, verifications: [submission(VerificationStatus.Verified)] })

      expect(stored(pending)?.status).toBe(DeviceCodeStatus.Approved)
      expect(stored(pending)?.verifications).toEqual([submission(VerificationStatus.Verified)])
    })

    it('approves an Approved code again', () => {
      const approved = code('a', DeviceCodeStatus.Approved, 'p1')
      const changed = { ...approved, verifications: [submission(VerificationStatus.Verified)] }
      service.approve(changed)
      expect(stored(approved)).toEqual(changed)
    })
  })

  describe('decline', () => {
    it.each([DeviceCodeStatus.Pending, DeviceCodeStatus.Approved])(
      'declines a %s code with the message and leaves its submissions',
      (status) => {
        const record = code('a', status, 'p1', { verifications: [submission(VerificationStatus.Pending)] })

        service.decline(record, 'Photo unclear')

        expect(stored(record)).toEqual({ ...record, status: DeviceCodeStatus.Denied, userMessage: 'Photo unclear' })
      }
    )

    it('replaces the message of an earlier decline', () => {
      const denied = code('a', DeviceCodeStatus.Denied, 'p1', { userMessage: 'First' })
      service.decline(denied, 'Second')
      expect(stored(denied)?.userMessage).toBe('Second')
    })
  })

  describe('approveTransfer', () => {
    const emailVerification = { id: 1, emailAddress: 'card-form@example.test' }

    it("approves a code that had no identity under the approver's", () => {
      register('a')
      const pending = code('a', DeviceCodeStatus.Pending)

      service.approveTransfer(pending, 'p1')

      expect(stored(pending)).toEqual({ ...pending, status: DeviceCodeStatus.Approved, identityId: 'p1' })
      expect(service.identityIdOf('a')).toBe('p1')
    })

    it('drops a pending email verification', () => {
      const pending = code('a', DeviceCodeStatus.Pending, 'p1', { emailVerification })
      service.approveTransfer(pending, 'p1')
      expect(stored(pending)).not.toHaveProperty('emailVerification')
    })

    it('drops an address confirmed under another identity', () => {
      const pending = code('a', DeviceCodeStatus.Pending, 'p2', { verifiedEmail: 'card-form@example.test' })
      service.approveTransfer(pending, 'p1')
      expect(stored(pending)).not.toHaveProperty('verifiedEmail')
    })

    it('keeps an address confirmed under the same identity', () => {
      const pending = code('a', DeviceCodeStatus.Pending, 'p1', { verifiedEmail: 'own@example.test' })
      service.approveTransfer(pending, 'p1')
      expect(stored(pending)?.verifiedEmail).toBe('own@example.test')
    })
  })

  describe('completeNewest', () => {
    it('completes only the newest Approved code and leaves a newer Pending one and the identity alone', () => {
      register('a')
      const older = code('a', DeviceCodeStatus.Approved, 'p1')
      const newest = code('a', DeviceCodeStatus.Approved, 'p1')
      const pending = code('a', DeviceCodeStatus.Pending, 'p2')

      service.completeNewest('a')

      expect(deviceCodes.get(older.deviceCode)?.status).toBe(DeviceCodeStatus.Approved)
      expect(deviceCodes.get(newest.deviceCode)?.status).toBe(DeviceCodeStatus.Completed)
      expect(deviceCodes.get(pending.deviceCode)?.status).toBe(DeviceCodeStatus.Pending)
      expect(service.identityIdOf('a')).toBe('p1')
    })

    it('does nothing when no code is Approved', () => {
      register('a')
      const completed = code('a', DeviceCodeStatus.Completed, 'p1')
      const pending = code('a', DeviceCodeStatus.Pending, 'p2')

      service.completeNewest('a')

      expect(deviceCodes.get(completed.deviceCode)).toEqual(completed)
      expect(deviceCodes.get(pending.deviceCode)).toEqual(pending)
    })
  })

  describe('confirmedEmail', () => {
    it('prefers the registration address over the identity', () => {
      code('a', DeviceCodeStatus.Approved, 'p1', { verifiedEmail: 'device@example.test' })
      expect(service.confirmedEmail('a', identity('p1', 'persona@example.test'))).toBe('device@example.test')
    })

    it("falls back to the identity's when no code of that client and identity has one", () => {
      code('a', DeviceCodeStatus.Approved, 'p1')
      expect(service.confirmedEmail('a', identity('p1', 'persona@example.test'))).toBe('persona@example.test')
      expect(service.confirmedEmail('a', identity('p1'))).toBeUndefined()
    })

    it("ignores another client's and another identity's address", () => {
      code('b', DeviceCodeStatus.Approved, 'p1', { verifiedEmail: 'other-client@example.test' })
      code('a', DeviceCodeStatus.Approved, 'p2', { verifiedEmail: 'other-identity@example.test' })
      expect(service.confirmedEmail('a', identity('p1', 'persona@example.test'))).toBe('persona@example.test')
    })

    it('returns a blank registration address raw, with no fallback and no trim', () => {
      code('a', DeviceCodeStatus.Approved, 'p1', { verifiedEmail: '  ' })
      expect(service.confirmedEmail('a', identity('p1', 'persona@example.test'))).toBe('  ')
    })
  })

  describe('registrableCode', () => {
    it('gives a live Pending code of the client', () => {
      const pending = code('a', DeviceCodeStatus.Pending, 'p1')
      expect(service.registrableCode('a', pending.deviceCode, NOW)).toEqual(pending)
    })

    it('gives nothing for an unknown code, another client, a code that is not Pending, or one expiring at now', () => {
      const pending = code('a', DeviceCodeStatus.Pending)
      const approved = code('a', DeviceCodeStatus.Approved, 'p1')
      const expiring = code('a', DeviceCodeStatus.Pending, undefined, { expiresAt: NOW })
      expect(service.registrableCode('a', 'unknown', NOW)).toBeUndefined()
      expect(service.registrableCode('b', pending.deviceCode, NOW)).toBeUndefined()
      expect(service.registrableCode('a', approved.deviceCode, NOW)).toBeUndefined()
      expect(service.registrableCode('a', expiring.deviceCode, NOW)).toBeUndefined()
    })
  })
})
