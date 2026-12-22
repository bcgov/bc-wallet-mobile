import { VerificationRecord, VerificationStatus } from '../../../common/store/device-code.store.js'
import type { VerificationStatusResponse } from '../dto/verification.dto.js'
import { resourceNotFound } from '../errors/evidence.error.js'

// The tail of the app's "Requests are usually reviewed {{turnaround}}."; this is the app's own default.
const AVG_TURNAROUND_TIME_MESSAGE = 'within 2 business days'

export const pending = ({ id }: Pick<VerificationRecord, 'id'>): VerificationStatusResponse => ({
  id,
  status: 'pending',
  avg_turnaround_time_message: AVG_TURNAROUND_TIME_MESSAGE,
})

/**
 * Only an unfinished request carries the turnaround message.
 * @throws EvidenceError 404 for an entry the user cancelled.
 */
export const statusOf = (entry: VerificationRecord): VerificationStatusResponse => {
  switch (entry.status) {
    case VerificationStatus.Verified:
      return { id: entry.id, status: 'verified' }
    case VerificationStatus.CancelledByAgent:
      return {
        id: entry.id,
        status: 'cancelled',
        ...(entry.statusMessage === undefined ? {} : { status_message: entry.statusMessage }),
      }
    case VerificationStatus.CancelledByUser:
      throw resourceNotFound()
    case VerificationStatus.Pending:
      return pending(entry)
  }
}
