import type { Resettable } from './resettable.js'

/** Resets every store at once; `StoreModule` lists them, and a new store must be added there. */
export class StoreResetService implements Resettable {
  constructor(private readonly stores: Resettable[]) {}

  resetAll() {
    for (const store of this.stores) store.resetAll()
  }

  reset(clientId: string) {
    for (const store of this.stores) store.reset(clientId)
  }
}
