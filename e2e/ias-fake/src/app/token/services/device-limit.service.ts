import { Injectable } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import { DEFAULT_DEVICE_LIMIT, DeviceLimitStore } from '../../../common/store/device-limit.store.js'
import { carriesBody, hasQuery, invalid, isIntegerIn, parseJsonBody } from '../../scenarios/services/parser-support.js'
import type { DeviceLimitView, SetDeviceLimitDto } from '../dto/device-limit.dto.js'

const BODY_KEYS: readonly (keyof SetDeviceLimitDto)[] = ['max_devices']
// The largest 32-bit integer.
const MAX_DEVICE_LIMIT = 2_147_483_647

@Injectable()
export class DeviceLimitService {
  constructor(private readonly store: DeviceLimitStore) {}

  view(): DeviceLimitView {
    return { max_devices: this.store.get() }
  }

  /** @throws BadRequestException for a query string or a bad body, before any change. */
  set(query: unknown, headers: IncomingHttpHeaders, body: unknown): DeviceLimitView {
    // The limit is global, so a client_id must not be silently ignored.
    if (hasQuery(query)) throw invalid('PUT takes no query string')
    const { max_devices: limit } = parseJsonBody(headers, body, BODY_KEYS)
    if (!isIntegerIn(limit, { min: 1, max: MAX_DEVICE_LIMIT })) {
      throw invalid(`max_devices must be an integer from 1 to ${MAX_DEVICE_LIMIT}`)
    }
    this.store.save(limit)
    return this.view()
  }

  /** @throws BadRequestException for a query string or a body. */
  restore(query: unknown, headers: IncomingHttpHeaders): void {
    if (hasQuery(query) || carriesBody(headers)) throw invalid('DELETE takes no query string and no body')
    this.store.save(DEFAULT_DEVICE_LIMIT)
  }
}
