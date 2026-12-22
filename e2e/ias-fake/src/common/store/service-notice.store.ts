import type { AppPlatform } from './app-version.store.js'
import type { Resettable } from './resettable.js'

export interface ServiceNotice {
  message: string
  contactLink?: string
}

export abstract class ServiceNoticeStore implements Resettable {
  abstract get(platform: AppPlatform): ServiceNotice | undefined
  abstract save(platform: AppPlatform, notice: ServiceNotice): void
  abstract delete(platform: AppPlatform): void
  abstract resetAll(): void
  /** Does nothing: a notice belongs to a platform, not to a client. */
  abstract reset(clientId: string): void
}

export class InMemoryServiceNoticeStore extends ServiceNoticeStore {
  private readonly notices = new Map<AppPlatform, ServiceNotice>()

  get(platform: AppPlatform) {
    return structuredClone(this.notices.get(platform))
  }

  save(platform: AppPlatform, notice: ServiceNotice) {
    this.notices.set(platform, structuredClone(notice))
  }

  delete(platform: AppPlatform) {
    this.notices.delete(platform)
  }

  resetAll() {
    this.notices.clear()
  }

  reset() {}
}
