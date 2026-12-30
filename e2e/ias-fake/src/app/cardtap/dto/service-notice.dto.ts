import type { AppPlatform } from '../../../common/store/app-version.store.js'

export type ServiceNoticeDto = { message: string; contact_link?: string }

export type ServiceNoticeView = Record<AppPlatform, ServiceNoticeDto | null>

export type PublishServiceNoticeDto = {
  os?: AppPlatform
  message?: string
  contact_link?: string
}
