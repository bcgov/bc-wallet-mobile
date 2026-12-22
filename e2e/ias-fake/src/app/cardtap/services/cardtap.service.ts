import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import {
  APP_PLATFORMS,
  AppPlatform,
  AppVersions,
  AppVersionStore,
  DEFAULT_APP_VERSIONS,
} from '../../../common/store/app-version.store.js'
import { ServiceNoticeStore } from '../../../common/store/service-notice.store.js'
import type { StatusResponse } from '../dto/status-response.dto.js'
import type { TermsResponse } from '../dto/terms-response.dto.js'

const versionFields = ({ minBuild, supportedVersions }: AppVersions) => ({
  minVersion: String(minBuild),
  minVersionNumber: supportedVersions[0],
  minVersionMessage: 'You must update this app to continue',
  supportedVersions,
})

/** The default version fields, unchanged by whatever `/__fake/app-versions` holds. */
export const VERSIONS = versionFields(DEFAULT_APP_VERSIONS)

// The app splits `date` on '-', so it must be yyyy-MM-dd.
const TERMS: TermsResponse = {
  version: '1',
  date: '2026-01-01',
  html: '<p>NOT PRODUCTION. Synthetic terms of use served by the BCSC IAS fake.</p>',
}

@Injectable()
export class CardtapService {
  constructor(
    private readonly urls: PublicUrlService,
    private readonly appVersions: AppVersionStore,
    private readonly serviceNotices: ServiceNoticeStore
  ) {}

  /** `os` is not validated: one that is not an app platform gets the default versions. */
  status(req: Request, os: string): StatusResponse {
    const platform = APP_PLATFORMS.find((known) => known === os)
    return {
      ...(platform === undefined ? VERSIONS : versionFields(this.appVersions.get(platform))),
      service: 'IAS',
      status: 'ok',
      ...this.noticeFields(req, platform),
    }
  }

  private noticeFields(req: Request, platform: AppPlatform | undefined) {
    const notice = platform === undefined ? undefined : this.serviceNotices.get(platform)
    return {
      ...(notice === undefined ? {} : { statusMessage: notice.message }),
      contactLink: notice?.contactLink ?? this.urls.urlFor(req, '/static/help/contact-us.html'),
    }
  }

  terms(): TermsResponse {
    return TERMS
  }
}
