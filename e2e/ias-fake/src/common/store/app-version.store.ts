import type { Resettable } from './resettable.js'

export const APP_PLATFORMS = ['ios', 'android'] as const
export type AppPlatform = (typeof APP_PLATFORMS)[number]

export interface AppVersions {
  minBuild: number
  /** Lowest build first: the first is the minimum version. */
  supportedVersions: string[]
}

/** Low enough that the app asks for no update at its checked-in builds (2801 / 4.3.0). */
export const DEFAULT_APP_VERSIONS: AppVersions = { minBuild: 1, supportedVersions: ['1.0.0'] }

export abstract class AppVersionStore implements Resettable {
  abstract get(platform: AppPlatform): AppVersions
  abstract save(platform: AppPlatform, versions: AppVersions): void
  abstract resetAll(): void
  /** Does nothing: the versions belong to a platform, not to a client. */
  abstract reset(clientId: string): void
}

export class InMemoryAppVersionStore extends AppVersionStore {
  private readonly versions = new Map<AppPlatform, AppVersions>()

  get(platform: AppPlatform) {
    return structuredClone(this.versions.get(platform) ?? DEFAULT_APP_VERSIONS)
  }

  save(platform: AppPlatform, versions: AppVersions) {
    this.versions.set(platform, structuredClone(versions))
  }

  resetAll() {
    this.versions.clear()
  }

  reset() {}
}
