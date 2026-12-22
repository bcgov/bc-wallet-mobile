import type { Resettable } from './resettable.js'

export interface UsedAttestation {
  /** The old device whose QR JWT this was; with `jti`, the key. */
  approverClientId: string
  jti: string
  /** The new device the transfer registered. */
  clientId: string
}

export abstract class AttestationStore implements Resettable {
  abstract get(approverClientId: string, jti: string): UsedAttestation | undefined
  abstract save(record: UsedAttestation): void
  abstract resetAll(): void
  /** Drops the records where the client is either side of the transfer. */
  abstract reset(clientId: string): void
}

export class InMemoryAttestationStore extends AttestationStore {
  private readonly used = new Map<string, UsedAttestation>()

  get(approverClientId: string, jti: string) {
    return this.used.get(keyOf(approverClientId, jti))
  }

  save(record: UsedAttestation) {
    this.used.set(keyOf(record.approverClientId, record.jti), record)
  }

  resetAll() {
    this.used.clear()
  }

  reset(clientId: string) {
    for (const [key, record] of this.used) {
      if (record.approverClientId === clientId || record.clientId === clientId) this.used.delete(key)
    }
  }
}

// A newline cannot appear in a client id, so two pairs never share a key.
const keyOf = (approverClientId: string, jti: string): string => `${approverClientId}\n${jti}`
