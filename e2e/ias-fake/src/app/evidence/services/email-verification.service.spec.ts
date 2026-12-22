import { Test } from '@nestjs/testing'
import { SignJWT } from 'jose'

import { DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { IdentityStore } from '../../../common/store/identity.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { EvidenceError } from '../errors/evidence.error.js'
import { EmailVerificationService } from './email-verification.service.js'

const CLIENT = 'client-a'
const DEVICE_CODE = 'device-code-a'
const ADDRESS = 'velma.dinkley@example.test'

const bearerFor = async (claims: Record<string, string>) =>
  `Bearer ${await new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).sign(new Uint8Array(32))}`

describe('EmailVerificationService', () => {
  let service: EmailVerificationService
  let deviceCodes: DeviceCodeStore
  let identities: IdentityStore
  let bearer: string

  const status = (call: () => unknown): number | undefined => {
    try {
      call()
    } catch (error) {
      if (error instanceof EvidenceError) return error.status
      throw error
    }
    return undefined
  }

  const seedRecord = (overrides: { identityId?: string } = { identityId: 'velma' }) =>
    deviceCodes.save({
      deviceCode: DEVICE_CODE,
      userCode: 'ABCDEFGH',
      clientId: CLIENT,
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
      ...overrides,
    })

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule],
      providers: [EmailVerificationService],
    }).compile()
    service = moduleRef.get(EmailVerificationService)
    deviceCodes = moduleRef.get(DeviceCodeStore)
    identities = moduleRef.get(IdentityStore)
    bearer = await bearerFor({ client_id: CLIENT, device_code: DEVICE_CODE })
    seedRecord()
  })

  it('confirms a record with no linked identity, storing the address on the record only', () => {
    seedRecord({})
    const before = structuredClone(identities.list())
    const { email_address_id } = service.create(bearer, { email_address: ADDRESS })

    expect(
      status(() => service.confirm(bearer, String(email_address_id), { verification_code: '123456' }))
    ).toBeUndefined()
    expect(identities.list()).toEqual(before)
    expect(deviceCodes.get(DEVICE_CODE)?.verifiedEmail).toBe(ADDRESS)
  })

  it('replaces the pending verification with a new id, and the old id answers 404', () => {
    const first = service.create(bearer, { email_address: ADDRESS }).email_address_id
    const second = service.create(bearer, { email_address: ADDRESS }).email_address_id

    expect(second).not.toBe(first)
    expect(status(() => service.confirm(bearer, String(first), { verification_code: '123456' }))).toBe(404)
    expect(status(() => service.confirm(bearer, String(second), { verification_code: '123456' }))).toBeUndefined()
  })

  it('never reissues an id, including a confirmed one', () => {
    const ids = [1, 2, 3].map(() => service.create(bearer, { email_address: ADDRESS }).email_address_id)
    expect(new Set(ids).size).toBe(3)
    expect(ids[1]).toBeGreaterThan(ids[0])
    for (const id of ids.slice(0, 2)) {
      expect(status(() => service.confirm(bearer, String(id), { verification_code: '123456' }))).toBe(404)
    }

    service.confirm(bearer, String(ids[2]), { verification_code: '123456' })
    const next = service.create(bearer, { email_address: ADDRESS }).email_address_id
    expect(ids).not.toContain(next)
    expect(status(() => service.confirm(bearer, String(ids[2]), { verification_code: '123456' }))).toBe(404)
  })

  it('clears the pending verification on confirm and keeps the rest of the record', () => {
    const id = service.create(bearer, { email_address: ADDRESS }).email_address_id
    service.confirm(bearer, String(id), { verification_code: '123456' })

    expect(deviceCodes.get(DEVICE_CODE)).toMatchObject({
      userCode: 'ABCDEFGH',
      status: DeviceCodeStatus.Pending,
      identityId: 'velma',
    })
    expect(deviceCodes.get(DEVICE_CODE)).not.toHaveProperty('emailVerification')
    expect(deviceCodes.get(DEVICE_CODE)?.verifiedEmail).toBe(ADDRESS)
    expect(identities.get('velma')?.verifiedEmail).toBeUndefined()
  })

  it('keeps the pending verification when the code is wrong', () => {
    const id = service.create(bearer, { email_address: ADDRESS }).email_address_id

    expect(status(() => service.confirm(bearer, String(id), { verification_code: '000000' }))).toBe(404)
    expect(deviceCodes.get(DEVICE_CODE)?.emailVerification?.id).toBe(id)
  })

  it('formats the code after trimming but compares the raw string', () => {
    const id = String(service.create(bearer, { email_address: ADDRESS }).email_address_id)

    expect(status(() => service.confirm(bearer, id, { verification_code: ' 123456 ' }))).toBe(404)
    expect(deviceCodes.get(DEVICE_CODE)?.emailVerification).toBeDefined()
    expect(deviceCodes.get(DEVICE_CODE)?.verifiedEmail).toBeUndefined()
    expect(status(() => service.confirm(bearer, id, { verification_code: '123456' }))).toBeUndefined()
  })

  it.each([undefined, null, 'text', 42, ['email_address'], { email_address: 5 }, { email_address: null }])(
    'counts a body of %j as a missing address',
    (body) => {
      expect(status(() => service.create(bearer, body))).toBe(400)
    }
  )

  it.each([undefined, null, 'text', [], { verification_code: 123456 }, { verification_code: ['123456'] }])(
    'counts a body of %j as a missing code',
    (body) => {
      const id = String(service.create(bearer, { email_address: ADDRESS }).email_address_id)
      expect(status(() => service.confirm(bearer, id, body))).toBe(400)
      expect(deviceCodes.get(DEVICE_CODE)?.emailVerification).toBeDefined()
    }
  )

  it('answers 404 for a non-numeric id', () => {
    service.create(bearer, { email_address: ADDRESS })
    expect(status(() => service.confirm(bearer, 'abc', { verification_code: '123456' }))).toBe(404)
  })

  it('answers 404 when nothing is pending', () => {
    expect(status(() => service.confirm(bearer, '1', { verification_code: '123456' }))).toBe(404)
  })

  describe('completeForUserCode', () => {
    const verify = () => service.create(bearer, { email_address: ADDRESS }).email_address_id

    it('stores the address on the registration, not the persona, and drops the pending verification', () => {
      const id = verify()
      expect(service.completeForUserCode('ABCDEFGH', ADDRESS)).toBe('completed')

      expect(deviceCodes.get(DEVICE_CODE)?.verifiedEmail).toBe(ADDRESS)
      expect(identities.get('velma')?.verifiedEmail).toBeUndefined()
      expect(deviceCodes.get(DEVICE_CODE)).not.toHaveProperty('emailVerification')
      expect(status(() => service.confirm(bearer, String(id), { verification_code: '123456' }))).toBe(404)
    })

    it('compares the trimmed address exactly', () => {
      verify()
      expect(service.completeForUserCode('ABCDEFGH', `  ${ADDRESS}  `)).toBe('completed')
    })

    it('answers not-found for an unknown code and for a record with nothing pending', () => {
      verify()
      expect(service.completeForUserCode('ZZZZZZZZ', ADDRESS)).toBe('not-found')
      service.completeForUserCode('ABCDEFGH', ADDRESS)
      expect(service.completeForUserCode('ABCDEFGH', ADDRESS)).toBe('not-found')
    })

    it.each(['other@example.test', ADDRESS.toUpperCase()])(
      'answers email-mismatch for %s and leaves everything as it was',
      (expected) => {
        const id = verify()
        const record = structuredClone(deviceCodes.get(DEVICE_CODE))
        const people = structuredClone(identities.list())

        expect(service.completeForUserCode('ABCDEFGH', expected)).toBe('email-mismatch')
        expect(deviceCodes.get(DEVICE_CODE)).toEqual(record)
        expect(identities.list()).toEqual(people)
        expect(status(() => service.confirm(bearer, String(id), { verification_code: '123456' }))).toBeUndefined()
      }
    )

    it('completes a record with no identity and stores nothing', () => {
      seedRecord({})
      verify()
      const before = structuredClone(identities.list())

      expect(service.completeForUserCode('ABCDEFGH', ADDRESS)).toBe('completed')
      expect(identities.list()).toEqual(before)
      expect(deviceCodes.get(DEVICE_CODE)).not.toHaveProperty('emailVerification')
    })
  })
})
