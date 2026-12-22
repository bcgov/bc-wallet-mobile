import { Test } from '@nestjs/testing'
import { SignJWT } from 'jose'

import { DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { EvidenceError } from '../errors/evidence.error.js'
import { EmailVerificationService } from './email-verification.service.js'

const CLIENT = 'client-a'
const DEVICE_CODE = 'device-code-a'

const jwtFor = (claims: Record<string, unknown>) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).sign(new Uint8Array(32))

const statusOf = (call: () => unknown): number | undefined => {
  try {
    call()
  } catch (error) {
    if (error instanceof EvidenceError) return error.status
    throw error
  }
  return undefined
}

describe('EmailVerificationService bearer authentication', () => {
  let service: EmailVerificationService
  let deviceCodes: DeviceCodeStore

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule],
      providers: [EmailVerificationService],
    }).compile()
    service = moduleRef.get(EmailVerificationService)
    deviceCodes = moduleRef.get(DeviceCodeStore)
    deviceCodes.save({
      deviceCode: DEVICE_CODE,
      userCode: 'ABCDEFGH',
      clientId: CLIENT,
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
    })
  })

  it('rejects a blank client_id even when the record holds the same blank value', async () => {
    deviceCodes.save({
      deviceCode: 'blank-client-code',
      userCode: 'BLANKCLI',
      clientId: '  ',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
    })
    const bearer = `Bearer ${await jwtFor({ client_id: '  ', device_code: 'blank-client-code' })}`
    expect(statusOf(() => service.create(bearer, { email_address: 'a@example.test' }))).toBe(401)
    expect(statusOf(() => service.confirm(bearer, '1', { verification_code: '123456' }))).toBe(401)
  })

  it('rejects a non-Bearer scheme with 401', async () => {
    const token = await jwtFor({ client_id: CLIENT, device_code: DEVICE_CODE })
    expect(statusOf(() => service.create(`Basic ${token}`, { email_address: 'a@example.test' }))).toBe(401)
  })

  it('accepts a lower-case bearer scheme', async () => {
    const token = await jwtFor({ client_id: CLIENT, device_code: DEVICE_CODE })
    expect(service.create(`bearer ${token}`, { email_address: 'a@example.test' })).toMatchObject({
      email_address: 'a@example.test',
    })
  })
})
