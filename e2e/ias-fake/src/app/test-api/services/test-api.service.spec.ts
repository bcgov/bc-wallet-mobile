import { BadRequestException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { randomInt } from 'node:crypto'

import {
  DeviceCodeRecord,
  DeviceCodeStatus,
  DeviceCodeStore,
  VerificationStatus,
} from '../../../common/store/device-code.store.js'
import { IdentityStore } from '../../../common/store/identity.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { DeviceRegistrationsModule } from '../../device-registrations/device-registrations.module.js'
import { EmailVerificationService } from '../../evidence/services/email-verification.service.js'
import { VerificationService } from '../../evidence/services/verification.service.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import { TestApiService } from './test-api.service.js'

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, randomInt: vi.fn(actual.randomInt) }
})

describe('TestApiService', () => {
  let service: TestApiService
  let identities: IdentityStore
  let deviceCodes: DeviceCodeStore
  const now = new Date('2026-06-15T12:00:00Z')

  afterEach(() => {
    vi.mocked(randomInt).mockReset()
  })

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, DeviceRegistrationsModule],
      providers: [TestApiService, EmailVerificationService, VerificationService],
    }).compile()
    service = moduleRef.get(TestApiService)
    identities = moduleRef.get(IdentityStore)
    deviceCodes = moduleRef.get(DeviceCodeStore)
  })

  describe('createAccount', () => {
    it('draws again past a serial a persona holds and saves the second', () => {
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 1)
        .mockImplementationOnce(() => 2)
      identities.save({ ...identities.list()[0], id: 'holder', csn: 'C00000001' })

      const { csn } = service.createAccount({ cardType: 'COMBO', birthDate: '1990-05-17' }, now)
      expect(csn).toBe('C00000002')
      expect(identities.list().filter((identity) => identity.csn === csn)).toHaveLength(1)
    })

    it('draws again past a serial a renewal retired, so it is never reissued', () => {
      vi.mocked(randomInt)
        .mockImplementationOnce(() => 1)
        .mockImplementationOnce(() => 2)
      const retiree = {
        ...identities.list()[0],
        id: 'retiree',
        csn: 'C00000009',
        birthdate: '1990-01-01',
        card: { supersededSerials: [{ csn: 'C00000001', event: 'Replace' as const }] },
      }
      identities.save(retiree)

      const { csn } = service.createAccount({ cardType: 'COMBO', birthDate: '1990-05-17' }, now)
      expect(csn).toBe('C00000002')
      expect(identities.getByCsn('C00000001')).toBeUndefined()
    })

    it('records the card state: a five-year expiry and the printed address and given names', () => {
      const { csn } = service.createAccount({ cardType: 'COMBO', givenName2: 'Lee', givenName3: 'Ann' }, now)
      const identity = identities.getByCsn(csn)!
      expect(identity.card).toEqual({
        expiry: '2031-06-15',
        printedAddress: identity.address,
        printedGivenNames: ['Lee', 'Ann'],
      })
      expect(identity.card?.printedAddress).not.toBe(identity.address)
      expect(identity.middleNames).toBe('Lee Ann')
    })

    it('stores the values it was sent', () => {
      const { csn } = service.createAccount(
        {
          cardType: 'STANDALONE',
          birthDate: '1990-05-17',
          surname: 'Tester',
          givenName1: 'Casey',
          givenName2: 'Lee',
          gender: 'U',
          cardAddressLine1: '9 Test Rd',
          postalCode: 'V8V 1A1',
          groupingLabel: 'run-1',
          cardAddressLine2: 'ignored',
        },
        now
      )
      const stored = identities.getByCsn(csn)
      expect(stored).toMatchObject({
        cardType: 'STANDALONE',
        birthdate: '1990-05-17',
        familyName: 'Tester',
        givenName: 'Casey',
        middleNames: 'Lee',
        gender: 'U',
        address: { streetAddress: '9 Test Rd', postalCode: 'V8V 1A1' },
      })
      expect(stored?.verificationOptions).toBe('video_call back_check counter')
    })

    it('generates every attribute from cardType alone', () => {
      const { csn, birthDate } = service.createAccount({ cardType: 'NONPHOTO' }, now)
      const stored = identities.getByCsn(csn)
      expect(stored).toMatchObject({ cardType: 'NONPHOTO', birthdate: birthDate })
      expect(stored?.familyName).toMatch(/^FAKE[A-Z]{8}$/)
      expect(stored?.givenName).not.toBe('')
      expect(stored?.middleNames).not.toBe('')
      expect(['M', 'F', 'X']).toContain(stored?.gender)
      expect(stored?.address.streetAddress).toMatch(/ FAKE ST$/)
      expect(birthDate >= '1946-06-15' && birthDate <= '2010-06-15').toBe(true)
    })

    it.each([
      [6, 'counter'],
      [11, 'counter'],
      [12, 'video_call back_check counter'],
    ])('stores the options for a generated age of %i', (age, expected) => {
      const { csn } = service.createAccount({ cardType: 'COMBO', ageFrom: age, ageTo: age }, now)
      expect(identities.getByCsn(csn)?.verificationOptions).toBe(expected)
    })

    it('leaves the options absent for an adult NONPHOTO card', () => {
      const { csn } = service.createAccount({ cardType: 'NONPHOTO', ageFrom: 40, ageTo: 40 }, now)
      expect(identities.getByCsn(csn)).not.toHaveProperty('verificationOptions')
    })
  })

  describe('decide', () => {
    const save = (userMessage?: string) =>
      deviceCodes.save({
        deviceCode: 'dc',
        userCode: 'ABCDEFGH',
        clientId: 'client-a',
        identityId: 'shaggy',
        status: DeviceCodeStatus.Pending,
        expiresAt: new Date(now.getTime() + 60_000),
        ...(userMessage ? { userMessage } : {}),
      })

    const thrown = (fn: () => unknown): EmptyBodyException => {
      try {
        fn()
      } catch (error) {
        return error as EmptyBodyException
      }
      throw new Error('expected a throw')
    }

    it('validates the body before the channel and the usercode', () => {
      expect(() => service.decide('NOPE', { channel: 'LIVE_VIDEO' })).toThrow(/decision/)
    })

    it('answers 501 for LIVE_VIDEO before it looks the code up', () => {
      expect(thrown(() => service.decide('NOPE', { channel: 'LIVE_VIDEO', decision: 'APPROVE' })).status).toBe(501)
    })

    it('answers 400 for an unknown code and leaves the stores alone', () => {
      save('Photo unclear')
      const record = structuredClone(deviceCodes.get('dc'))
      const people = structuredClone(identities.list())

      const error = thrown(() => service.decide('NOPE', { channel: 'COUNTER', decision: 'APPROVE' }))
      expect(error).toBeInstanceOf(EmptyBodyException)
      expect(error.status).toBe(400)
      expect(deviceCodes.getByUserCode('NOPE')).toBeUndefined()
      expect(deviceCodes.get('dc')).toEqual(record)
      expect(identities.list()).toEqual(people)
    })

    it('answers 400 for a completed registration and writes nothing', () => {
      save()
      deviceCodes.save({ ...(deviceCodes.get('dc') as DeviceCodeRecord), status: DeviceCodeStatus.Completed })
      const completed = structuredClone(deviceCodes.get('dc'))

      const error = thrown(() => service.decide('ABCDEFGH', { channel: 'COUNTER', decision: 'APPROVE' }))
      expect(error).toBeInstanceOf(EmptyBodyException)
      expect(error.status).toBe(400)
      expect(deviceCodes.get('dc')).toEqual(completed)
    })

    it('still decides an approved or denied registration again', () => {
      save()
      service.decide('ABCDEFGH', { channel: 'COUNTER', decision: 'DECLINE', userMessage: 'No', internalComment: 'Why' })
      service.decide('ABCDEFGH', { channel: 'COUNTER', decision: 'APPROVE' })
      expect(deviceCodes.get('dc')?.status).toBe(DeviceCodeStatus.Approved)
    })

    it('answers 501 for LIVE_VIDEO before it looks at the status', () => {
      save()
      deviceCodes.save({ ...(deviceCodes.get('dc') as DeviceCodeRecord), status: DeviceCodeStatus.Completed })
      expect(thrown(() => service.decide('ABCDEFGH', { channel: 'LIVE_VIDEO', decision: 'APPROVE' })).status).toBe(501)
    })

    describe('SEND_VIDEO', () => {
      const submitted = (): DeviceCodeRecord => ({
        ...(deviceCodes.get('dc') as DeviceCodeRecord),
        verifications: [{ id: 'verification-1', status: VerificationStatus.Pending, uploadUris: ['u1'] }],
      })

      it('answers 400 for an unknown usercode', () => {
        const error = thrown(() => service.decide('NOPE', { channel: 'SEND_VIDEO', decision: 'APPROVE' }))
        expect(error).toBeInstanceOf(EmptyBodyException)
        expect(error.status).toBe(400)
      })

      it('answers 400 with nothing submitted and leaves the record alone', () => {
        save()
        const before = structuredClone(deviceCodes.get('dc'))
        const error = thrown(() => service.decide('ABCDEFGH', { channel: 'SEND_VIDEO', decision: 'APPROVE' }))
        expect(error.status).toBe(400)
        expect(deviceCodes.get('dc')).toEqual(before)
      })

      it('answers VERIFIED and DECLINED for a pending submission, for a dashed lower-case usercode', () => {
        save()
        deviceCodes.save(submitted())
        expect(service.decide('abcd-efgh', { channel: 'SEND_VIDEO', decision: 'APPROVE' })).toEqual({
          status: 'VERIFIED',
        })

        save()
        deviceCodes.save(submitted())
        expect(
          service.decide('abcd-efgh', {
            channel: 'SEND_VIDEO',
            decision: 'DECLINE',
            userMessage: 'Photo unclear',
            internalComment: 'Blurry',
          })
        ).toEqual({ status: 'DECLINED' })
      })

      it('still validates a DECLINE without comments before any lookup', () => {
        expect(() => service.decide('NOPE', { channel: 'SEND_VIDEO', decision: 'DECLINE' })).toThrow(
          BadRequestException
        )
      })
    })

    it.each([
      [{ channel: 'COUNTER', decision: 'APPROVE' }],
      [{ channel: 'COUNTER', decision: 'DECLINE', userMessage: 'No', internalComment: 'Why' }],
    ])('leaves the submissions alone for a COUNTER decision %j', (body) => {
      save()
      deviceCodes.save({
        ...(deviceCodes.get('dc') as DeviceCodeRecord),
        verifications: [{ id: 'verification-1', status: VerificationStatus.Pending, uploadUris: ['u1'] }],
      })
      service.decide('ABCDEFGH', body)
      expect(deviceCodes.get('dc')?.verifications).toEqual([
        { id: 'verification-1', status: VerificationStatus.Pending, uploadUris: ['u1'] },
      ])
    })

    it('leaves the identity link and the expiry alone', () => {
      save()
      service.decide('abcd-efgh', { channel: 'COUNTER', decision: 'APPROVE' })
      expect(deviceCodes.get('dc')).toEqual({
        deviceCode: 'dc',
        userCode: 'ABCDEFGH',
        clientId: 'client-a',
        identityId: 'shaggy',
        status: DeviceCodeStatus.Approved,
        expiresAt: new Date(now.getTime() + 60_000),
      })
    })

    it('stores the decline message and drops it on approval', () => {
      save()
      service.decide('ABCDEFGH', { channel: 'COUNTER', decision: 'DECLINE', userMessage: 'No', internalComment: 'Why' })
      expect(deviceCodes.get('dc')).toMatchObject({ status: DeviceCodeStatus.Denied, userMessage: 'No' })
      expect(deviceCodes.get('dc')).not.toHaveProperty('internalComment')
      service.decide('ABCDEFGH', { channel: 'COUNTER', decision: 'APPROVE' })
      expect(deviceCodes.get('dc')).not.toHaveProperty('userMessage')
    })
  })

  describe('completeEmailVerification', () => {
    const ADDRESS = 'velma.dinkley@example.test'

    const save = (pending = true) =>
      deviceCodes.save({
        deviceCode: 'dc',
        userCode: 'ABCDEFGH',
        clientId: 'client-a',
        identityId: 'velma',
        status: DeviceCodeStatus.Approved,
        expiresAt: new Date(now.getTime() + 60_000),
        ...(pending ? { emailVerification: { id: 1, emailAddress: ADDRESS } } : {}),
      })

    const statusOf = (fn: () => unknown): number | undefined => {
      try {
        fn()
      } catch (error) {
        if (error instanceof EmptyBodyException) return error.status
        throw error
      }
      return undefined
    }

    it('completes a pending verification for a dashed lower-case usercode', () => {
      save()
      expect(statusOf(() => service.completeEmailVerification('abcd-efgh', { expectedEmailAddress: ADDRESS }))).toBe(
        undefined
      )
      expect(deviceCodes.get('dc')).not.toHaveProperty('emailVerification')
    })

    it('answers 404 for an unknown usercode and for nothing pending', () => {
      expect(statusOf(() => service.completeEmailVerification('NOPE', { expectedEmailAddress: ADDRESS }))).toBe(404)
      save(false)
      expect(statusOf(() => service.completeEmailVerification('ABCDEFGH', { expectedEmailAddress: ADDRESS }))).toBe(404)
    })

    it('answers 409 for another address, and the answer never carries either address', () => {
      save()
      const other = 'someone.else@example.test'
      let thrown: unknown
      try {
        service.completeEmailVerification('ABCDEFGH', { expectedEmailAddress: other })
      } catch (error) {
        thrown = error
      }
      expect(thrown).toBeInstanceOf(EmptyBodyException)
      expect((thrown as EmptyBodyException).status).toBe(409)
      expect((thrown as EmptyBodyException).message).not.toContain(ADDRESS)
      expect((thrown as EmptyBodyException).message).not.toContain(other)
      expect(deviceCodes.get('dc')?.emailVerification).toBeDefined()
    })

    it.each([
      undefined,
      {},
      { expectedEmailAddress: '' },
      { expectedEmailAddress: '   ' },
      { expectedEmailAddress: 5 },
    ])('rejects a body of %j with a 400 before any lookup, even for an unknown usercode', (body) => {
      expect(() => service.completeEmailVerification('NOSUCHCODE', body)).toThrow(BadRequestException)
    })

    it('rejects a malformed address with a 400 that does not repeat it, and writes nothing', () => {
      save()
      const malformed = 'not-an-address'
      let thrown: BadRequestException | undefined
      try {
        service.completeEmailVerification('ABCDEFGH', { expectedEmailAddress: malformed })
      } catch (error) {
        thrown = error as BadRequestException
      }
      expect(thrown).toBeInstanceOf(BadRequestException)
      expect(JSON.stringify(thrown?.getResponse())).not.toContain(malformed)
      expect(deviceCodes.get('dc')?.emailVerification).toBeDefined()
    })
  })
})
