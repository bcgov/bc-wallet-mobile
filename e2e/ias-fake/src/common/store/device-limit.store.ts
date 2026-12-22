import type { Resettable } from './resettable.js'

export const DEFAULT_DEVICE_LIMIT = 5

export abstract class DeviceLimitStore implements Resettable {
  abstract get(): number
  abstract save(limit: number): void
  abstract resetAll(): void
  /** Does nothing: the limit belongs to the fake, not to a client. */
  abstract reset(clientId: string): void
}

export class InMemoryDeviceLimitStore extends DeviceLimitStore {
  private limit = DEFAULT_DEVICE_LIMIT

  get() {
    return this.limit
  }

  save(limit: number) {
    this.limit = limit
  }

  resetAll() {
    this.limit = DEFAULT_DEVICE_LIMIT
  }

  reset() {}
}
