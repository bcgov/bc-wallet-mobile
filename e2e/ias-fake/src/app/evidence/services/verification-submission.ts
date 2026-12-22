import { DeviceCodeRecord, VerificationRecord, VerificationStatus } from '../../../common/store/device-code.store.js'
import { invalidParameter } from '../errors/evidence.error.js'
import { rawField } from './body-field.js'

const isUploadList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every((uri) => typeof uri === 'string')

/** @throws EvidenceError 400 unless the body carries a non-empty `upload_uris` list of strings. */
export const newSubmission = (id: string, body: unknown): VerificationRecord => {
  const uploadUris = rawField(body, 'upload_uris')
  if (!isUploadList(uploadUris)) throw invalidParameter('upload_uris is invalid')
  const sha256 = rawField(body, 'sha256')
  return {
    id,
    status: VerificationStatus.Pending,
    uploadUris: [...uploadUris],
    ...(typeof sha256 === 'string' && { sha256 }),
  }
}

export const findSubmission = (record: DeviceCodeRecord, id: string): VerificationRecord | undefined =>
  record.verifications?.find((entry) => entry.id === id)
