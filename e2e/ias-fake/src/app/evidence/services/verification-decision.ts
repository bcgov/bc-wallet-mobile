import { DeviceCodeRecord, VerificationRecord, VerificationStatus } from '../../../common/store/device-code.store.js'

export type VerificationDecision = { approved: boolean; statusMessage?: string }
export type DecisionOutcome = 'decided' | 'not-found'
export type DecisionPlan = { outcome: DecisionOutcome; updated?: DeviceCodeRecord }

const NOT_FOUND: DecisionPlan = { outcome: 'not-found' }

const applied = (
  record: DeviceCodeRecord,
  target: VerificationRecord,
  { approved, statusMessage }: VerificationDecision
): DeviceCodeRecord => {
  const decided: VerificationRecord = approved
    ? { ...target, status: VerificationStatus.Verified }
    : { ...target, status: VerificationStatus.CancelledByAgent, ...(statusMessage && { statusMessage }) }
  return { ...record, verifications: [...(record.verifications ?? []).slice(0, -1), decided] }
}

/**
 * Plans a decision on the registration's latest submission, whatever its status. Only a pending submission is
 * written; repeating the decision already made is a no-op, and the opposite one is refused.
 * A decline leaves the device code alone, so the user can submit again.
 */
export const planDecision = (record: DeviceCodeRecord | undefined, decision: VerificationDecision): DecisionPlan => {
  const target = record?.verifications?.at(-1)
  if (record === undefined || target === undefined) return NOT_FOUND

  const wanted = decision.approved ? VerificationStatus.Verified : VerificationStatus.CancelledByAgent
  if (target.status === wanted) return { outcome: 'decided' }
  if (target.status !== VerificationStatus.Pending) return NOT_FOUND
  return { outcome: 'decided', updated: applied(record, target, decision) }
}
