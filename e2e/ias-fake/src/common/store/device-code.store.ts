import type { Resettable } from './resettable.js'

export enum DeviceCodeStatus {
  Pending = 'pending',
  Approved = 'approved',
  Denied = 'denied',
  /** A refresh finalised the registration; the device code is no longer accepted. */
  Completed = 'completed',
}

export interface EmailVerificationRecord {
  id: number
  emailAddress: string
}

export interface EvidenceUploadRecord {
  /** The session reference in the advertised upload URI. */
  ref: string
  kind: 'photo' | 'video' | 'document'
  label?: string
  /** As declared in the metadata call; never compared with `received`. */
  declared: { contentType: string; contentLength: number; sha256?: string }
  /** Measured from the uploaded bytes, which are not kept; absent until an upload completes. */
  received?: { sha256: string; size: number; contentType?: string }
}

export enum VerificationStatus {
  Pending = 'pending',
  CancelledByUser = 'cancelled_by_user',
  Verified = 'verified',
  CancelledByAgent = 'cancelled',
}

export interface VerificationRecord {
  id: string
  status: VerificationStatus
  uploadUris: string[]
  sha256?: string
  /** The agent's message; set only on `CancelledByAgent`. */
  statusMessage?: string
}

export interface DeviceCodeRecord {
  deviceCode: string
  userCode: string
  clientId: string
  /** IdentityStore id, set once the code is linked to a person. */
  identityId?: string
  status: DeviceCodeStatus
  /** The agent's message to the user from a declined verification; absent unless declined. */
  userMessage?: string
  /** The registration's one pending email verification; a new one replaces it. */
  emailVerification?: EmailVerificationRecord
  /** Unmasked; the address confirmed on this registration. */
  verifiedEmail?: string
  evidenceUploads?: EvidenceUploadRecord[]
  /** In submission order; the last entry is the latest submission. */
  verifications?: VerificationRecord[]
  expiresAt: Date
}

// Strips dashes and all whitespace, not only spaces.
const normalizeUsercode = (usercode: string): string => usercode.replaceAll(/[\s-]/g, '').toUpperCase()

export abstract class DeviceCodeStore implements Resettable {
  abstract get(deviceCode: string): DeviceCodeRecord | undefined
  /** Matched ignoring case, whitespace and dashes: pass the code as received. */
  abstract getByUserCode(userCode: string): DeviceCodeRecord | undefined
  /** The client's records, oldest first. */
  abstract listByClient(clientId: string): DeviceCodeRecord[]
  /** The address on the client's newest code for that identity that has one, whatever its status. */
  abstract verifiedEmailFor(clientId: string, identityId: string): string | undefined
  abstract save(record: DeviceCodeRecord): void
  abstract delete(deviceCode: string): boolean
  abstract resetAll(): void
  abstract reset(clientId: string): void
}

export class InMemoryDeviceCodeStore extends DeviceCodeStore {
  private readonly codes = new Map<string, DeviceCodeRecord>()

  get(deviceCode: string) {
    return this.codes.get(deviceCode)
  }

  getByUserCode(userCode: string) {
    const wanted = normalizeUsercode(userCode)
    return [...this.codes.values()].find((code) => normalizeUsercode(code.userCode) === wanted)
  }

  listByClient(clientId: string) {
    return [...this.codes.values()].filter((code) => code.clientId === clientId)
  }

  verifiedEmailFor(clientId: string, identityId: string) {
    return this.listByClient(clientId).findLast(
      (code) => code.identityId === identityId && code.verifiedEmail !== undefined
    )?.verifiedEmail
  }

  save(record: DeviceCodeRecord) {
    this.codes.set(record.deviceCode, record)
  }

  delete(deviceCode: string) {
    return this.codes.delete(deviceCode)
  }

  resetAll() {
    this.codes.clear()
  }

  reset(clientId: string) {
    for (const [deviceCode, record] of this.codes) {
      if (record.clientId === clientId) this.codes.delete(deviceCode)
    }
  }
}
