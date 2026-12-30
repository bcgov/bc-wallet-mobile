import { Injectable } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import type { AppPlatform } from '../../../common/store/app-version.store.js'
import { ServiceNotice, ServiceNoticeStore } from '../../../common/store/service-notice.store.js'
import { invalid } from '../../scenarios/services/parser-support.js'
import type { PublishServiceNoticeDto, ServiceNoticeDto, ServiceNoticeView } from '../dto/service-notice.dto.js'
import { parsePlatformDelete, parsePlatformPut } from './platform-request.js'

const BODY_KEYS: readonly (keyof PublishServiceNoticeDto)[] = ['os', 'message', 'contact_link']
const MAX_MESSAGE_LENGTH = 512

const isMessage = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= MAX_MESSAGE_LENGTH

// The link is sent as given, and `URL.canParse` trims and repairs, so the raw string is checked too.
const isWebLink = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\/[^\s/\\\p{Cc}][^\s\\\p{Cc}]*$/iu.test(value) && URL.canParse(value)

const parseMessage = (value: unknown): string => {
  if (!isMessage(value)) {
    throw invalid(`message must be a non-blank string of at most ${MAX_MESSAGE_LENGTH} characters`)
  }
  return value
}

const parseContactLink = (value: unknown): string => {
  if (!isWebLink(value)) throw invalid('contact_link must be an absolute http or https URL')
  return value
}

const parseNotice = ({ message, contact_link: link }: Record<string, unknown>): ServiceNotice => ({
  message: parseMessage(message),
  ...(link === undefined ? {} : { contactLink: parseContactLink(link) }),
})

@Injectable()
export class ServiceNoticeService {
  constructor(private readonly store: ServiceNoticeStore) {}

  view(): ServiceNoticeView {
    return { ios: this.viewOf('ios'), android: this.viewOf('android') }
  }

  /** Replaces the whole notice. @throws BadRequestException for a query string or a bad body, before any change. */
  publish(query: unknown, headers: IncomingHttpHeaders, body: unknown): ServiceNoticeView {
    const { platforms, fields } = parsePlatformPut(query, headers, body, BODY_KEYS)
    const notice = parseNotice(fields)
    for (const platform of platforms) this.store.save(platform, notice)
    return this.view()
  }

  /** @throws BadRequestException for a body or a bad query. */
  clear(query: unknown, headers: IncomingHttpHeaders): void {
    for (const platform of parsePlatformDelete(query, headers)) this.store.delete(platform)
  }

  private viewOf(platform: AppPlatform): ServiceNoticeDto | null {
    const notice = this.store.get(platform)
    if (notice === undefined) return null
    const { message, contactLink } = notice
    return { message, ...(contactLink === undefined ? {} : { contact_link: contactLink }) }
  }
}
