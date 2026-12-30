import type { Resettable } from './resettable.js'

export interface PairingCodeRecord {
  /** Upper case; the key. */
  code: string
  transactionId: string
  /** The client the control API issued the code for; scopes `reset(clientId)`, not who may redeem it. */
  clientId: string
}

export abstract class PairingCodeStore implements Resettable {
  abstract get(code: string): PairingCodeRecord | undefined
  abstract save(record: PairingCodeRecord): void
  abstract delete(code: string): boolean
  abstract resetAll(): void
  abstract reset(clientId: string): void
}

export class InMemoryPairingCodeStore extends PairingCodeStore {
  private readonly codes = new Map<string, PairingCodeRecord>()

  get(code: string) {
    return this.codes.get(code)
  }

  save(record: PairingCodeRecord) {
    this.codes.set(record.code, record)
  }

  delete(code: string) {
    return this.codes.delete(code)
  }

  resetAll() {
    this.codes.clear()
  }

  reset(clientId: string) {
    for (const [code, record] of this.codes) {
      if (record.clientId === clientId) this.codes.delete(code)
    }
  }
}
