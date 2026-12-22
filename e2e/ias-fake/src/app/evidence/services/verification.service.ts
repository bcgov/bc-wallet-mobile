import { createHash, randomUUID } from 'node:crypto'

import { Injectable } from '@nestjs/common'

import { DeviceCodeRecord, DeviceCodeStore, VerificationStatus } from '../../../common/store/device-code.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type {
  VerificationId,
  VerificationPrompt,
  VerificationResponse,
  VerificationStatusResponse,
} from '../dto/verification.dto.js'
import { invalidParameter, notFound, resourceNotFound, serverError, unauthorized } from '../errors/evidence.error.js'
import { authenticate } from './pre-verification-auth.js'
import { type DecisionOutcome, planDecision, type VerificationDecision } from './verification-decision.js'
import { pending, statusOf } from './verification-status.js'
import { findSubmission, newSubmission } from './verification-submission.js'

export type { DecisionOutcome, VerificationDecision } from './verification-decision.js'

const PROMPTS: readonly VerificationPrompt[] = [
  { id: 1, prompt: 'Fake prompt 1 of 3: look straight at the camera' },
  { id: 2, prompt: 'Fake prompt 2 of 3: count aloud from one to three' },
  { id: 3, prompt: 'Fake prompt 3 of 3: touch your left shoulder' },
]

@Injectable()
export class VerificationService {
  // Never cleared, so an id stays known across a reset.
  private readonly issuedIds = new Set<VerificationId>()

  constructor(
    private readonly deviceCodes: DeviceCodeStore,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  /** Stores no submission until submit. The body is never read. */
  create(authorization: string | undefined): VerificationResponse {
    const record = authenticate(this.deviceCodes, authorization)
    const id = randomUUID()
    this.issuedIds.add(id)
    return this.issued(record, id)
  }

  prompts(authorization: string | undefined, id: VerificationId): VerificationResponse {
    const record = authenticate(this.deviceCodes, authorization)
    return this.issued(record, this.known(id))
  }

  /**
   * A pending id answers 200 again without reading the body or changing the first submission.
   * @throws EvidenceError 401, 400 for a never-issued id or a bad upload list, 404 once the user cancelled,
   * 500 for a decided id with a valid upload list.
   */
  submit(authorization: string | undefined, id: VerificationId, body: unknown): VerificationStatusResponse {
    const record = authenticate(this.deviceCodes, authorization)
    const existing = findSubmission(record, this.known(id))
    if (existing?.status === VerificationStatus.CancelledByUser) throw resourceNotFound()
    if (existing?.status === VerificationStatus.Pending) return pending(existing)

    const submitted = newSubmission(id, body)
    if (existing !== undefined) throw serverError()
    this.deviceCodes.save({ ...record, verifications: [...(record.verifications ?? []), submitted] })
    return pending(submitted)
  }

  /**
   * @throws EvidenceError 401, 400 for a never-issued id, 401 for an issued id this registration never submitted,
   * 404 once the user cancelled.
   */
  status(authorization: string | undefined, id: VerificationId): VerificationStatusResponse {
    const record = authenticate(this.deviceCodes, authorization)
    const existing = findSubmission(record, this.known(id))
    if (existing === undefined) throw unauthorized()
    return statusOf(existing)
  }

  /**
   * Decides the registration's latest submission, whatever its status. Returns rather than throws:
   * the Test API answers with empty-body statuses.
   */
  decideForUserCode(userCode: string, decision: VerificationDecision): DecisionOutcome {
    const { outcome, updated } = planDecision(this.registrations.decidableCode(userCode), decision)
    if (updated === undefined) return outcome
    if (decision.approved) this.registrations.approve(updated)
    else this.deviceCodes.save(updated)
    return outcome
  }

  /**
   * @throws EvidenceError 401, 400 for a never-issued id, 404 with an empty body for an issued id
   * that is not a pending submission of this registration.
   */
  cancel(authorization: string | undefined, id: VerificationId): void {
    const record = authenticate(this.deviceCodes, authorization)
    if (findSubmission(record, this.known(id))?.status !== VerificationStatus.Pending) throw notFound()
    const verifications = (record.verifications ?? []).map((entry) =>
      entry.id === id ? { ...entry, status: VerificationStatus.CancelledByUser } : entry
    )
    this.deviceCodes.save({ ...record, verifications })
  }

  private known(id: VerificationId): VerificationId {
    if (!this.issuedIds.has(id)) throw invalidParameter('id is invalid')
    return id
  }

  private issued(record: DeviceCodeRecord, id: VerificationId): VerificationResponse {
    const prompts = PROMPTS.map((prompt) => ({ ...prompt }))
    // The input is the fake's own: it is never checked on submit.
    const input = [record.clientId, record.deviceCode, id, ...prompts.map((prompt) => prompt.id)].join('$')
    return { id, sha256: createHash('sha256').update(input).digest('hex'), prompts }
  }
}
