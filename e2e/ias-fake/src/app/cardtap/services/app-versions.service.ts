import { Injectable } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import {
  AppPlatform,
  AppVersions,
  AppVersionStore,
  DEFAULT_APP_VERSIONS,
} from '../../../common/store/app-version.store.js'
import { invalid, isIntegerIn } from '../../scenarios/services/parser-support.js'
import type { AppVersionsView, SetAppVersionsDto } from '../dto/app-versions.dto.js'
import { parsePlatformDelete, parsePlatformPut } from './platform-request.js'

const BODY_KEYS: readonly (keyof SetAppVersionsDto)[] = ['os', 'min_build', 'supported_versions']
// The largest 32-bit integer.
const MAX_BUILD = 2_147_483_647
const MAX_VERSION_LENGTH = 16

// The app silently ignores a version that is not dotted numbers, so a typo is refused here instead.
const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_VERSION_LENGTH && /^\d+(\.\d+)*$/.test(value)

const isVersionList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length > 0 && value.every(isVersion)

const parseMinBuild = (value: unknown): number => {
  if (!isIntegerIn(value, { min: 1, max: MAX_BUILD })) {
    throw invalid(`min_build must be an integer from 1 to ${MAX_BUILD}`)
  }
  return value
}

const parseSupported = (value: unknown): string[] => {
  if (!isVersionList(value)) {
    throw invalid(
      `supported_versions must be a list of dotted numeric versions of at most ${MAX_VERSION_LENGTH} characters, such as 4.3.0`
    )
  }
  return [...new Set(value)]
}

const parseChanges = (body: Record<string, unknown>): Partial<AppVersions> => {
  const { min_build: minBuild, supported_versions: supported } = body
  if (minBuild === undefined && supported === undefined) throw invalid('give min_build, supported_versions or both')
  return {
    ...(minBuild === undefined ? {} : { minBuild: parseMinBuild(minBuild) }),
    ...(supported === undefined ? {} : { supportedVersions: parseSupported(supported) }),
  }
}

@Injectable()
export class AppVersionsService {
  constructor(private readonly store: AppVersionStore) {}

  view(): AppVersionsView {
    return { ios: this.viewOf('ios'), android: this.viewOf('android') }
  }

  /** @throws BadRequestException for a query string or a bad body, before anything is changed. */
  set(query: unknown, headers: IncomingHttpHeaders, body: unknown): AppVersionsView {
    const { platforms, fields } = parsePlatformPut(query, headers, body, BODY_KEYS)
    const changes = parseChanges(fields)
    for (const platform of platforms) this.store.save(platform, { ...this.store.get(platform), ...changes })
    return this.view()
  }

  /** Restores the defaults. @throws BadRequestException for a body or a bad query. */
  clear(query: unknown, headers: IncomingHttpHeaders): void {
    for (const platform of parsePlatformDelete(query, headers)) this.store.save(platform, DEFAULT_APP_VERSIONS)
  }

  private viewOf(platform: AppPlatform): AppVersionsView[AppPlatform] {
    const { minBuild, supportedVersions } = this.store.get(platform)
    return { min_build: minBuild, supported_versions: supportedVersions }
  }
}
