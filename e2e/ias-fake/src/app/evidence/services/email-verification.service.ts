import { Injectable } from '@nestjs/common'

import {
  DeviceCodeRecord,
  DeviceCodeStore,
  type EmailVerificationRecord,
} from '../../../common/store/device-code.store.js'
import type { EmailVerificationResponse } from '../dto/email-verification.dto.js'
import { badRequest, notFound } from '../errors/evidence.error.js'
import { field } from './body-field.js'
import { authenticate } from './pre-verification-auth.js'

// Fixed so a tester can type it on a device: no email is sent.
const CONFIRMATION_CODE = '123456'
const CODE_FORMAT = /^\d{6}$/

const confirmationCode = (body: unknown): string => {
  const code = field(body, 'verification_code')
  if (code === undefined) throw badRequest('verification_code is required')
  if (!CODE_FORMAT.test(code.trim())) throw badRequest('verification_code is invalid')
  return code
}

// The raw string is compared: " 123456 " passes the format check and still fails here.
const isConfirmable = (pending: EmailVerificationRecord, id: string, code: string): boolean =>
  String(pending.id) === id && code === CONFIRMATION_CODE

export type EmailCompletion = 'completed' | 'not-found' | 'email-mismatch'

@Injectable()
export class EmailVerificationService {
  // Never reset, so a replaced or confirmed id is never reissued.
  private nextId = 1

  constructor(private readonly deviceCodes: DeviceCodeStore) {}

  /**
   * Replaces the registration's pending verification; the app's "send new code" is this call again.
   * @throws EvidenceError 401 for an unrecognised pre-verification JWT, 400 for a missing address.
   */
  create(authorization: string | undefined, body: unknown): EmailVerificationResponse {
    const record = authenticate(this.deviceCodes, authorization)
    const address = field(body, 'email_address')?.trim()
    if (address === undefined) throw badRequest('email_address is required')

    const id = this.nextId++
    this.deviceCodes.save({ ...record, emailVerification: { id, emailAddress: address } })
    return { email_address: address, email_address_id: id }
  }

  /**
   * Stores the confirmed address on the registration.
   * @throws EvidenceError 401, 400 for a missing or malformed code, 404 for a wrong code or an id that is not pending.
   */
  confirm(authorization: string | undefined, id: string, body: unknown): void {
    const record = authenticate(this.deviceCodes, authorization)
    const code = confirmationCode(body)

    const pending = record.emailVerification
    if (pending === undefined || !isConfirmable(pending, id, code)) throw notFound()

    this.storeConfirmed(record, pending)
  }

  /**
   * Completes the registration's pending verification without the code; `expected` is only a match guard.
   * Returns rather than throws: the test API answers these as empty-body statuses, not evidence errors.
   */
  completeForUserCode(userCode: string, expected: string): EmailCompletion {
    const record = this.deviceCodes.getByUserCode(userCode)
    const pending = record?.emailVerification
    if (record === undefined || pending === undefined) return 'not-found'
    if (pending.emailAddress !== expected.trim()) return 'email-mismatch'
    this.storeConfirmed(record, pending)
    return 'completed'
  }

  private storeConfirmed(record: DeviceCodeRecord, pending: EmailVerificationRecord): void {
    const { emailVerification: _confirmed, ...rest } = record
    this.deviceCodes.save({ ...rest, verifiedEmail: pending.emailAddress })
  }
}
