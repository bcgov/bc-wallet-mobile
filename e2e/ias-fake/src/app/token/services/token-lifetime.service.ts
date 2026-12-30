import { Injectable, NotFoundException } from '@nestjs/common'

import { ClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { clientIdFromQuery } from '../../bearer-auth/client-selector.js'
import { firstUnknownKey, invalid, isIntegerIn, isRecord } from '../../scenarios/services/parser-support.js'
import type { SetTokenLifetimeDto, TokenLifetimeView } from '../dto/token-lifetime.dto.js'
import { REFRESH_TOKEN_SECONDS } from './token.service.js'

const KEYS: readonly (keyof SetTokenLifetimeDto)[] = ['refresh_token_seconds']

@Injectable()
export class TokenLifetimeService {
  constructor(
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore
  ) {}

  /**
   * Sets the lifetime the client's next device_code exchange gives its refresh token.
   * @throws BadRequestException for a bad selector or body; NotFoundException for an unknown usercode or client.
   */
  set(query: unknown, body: unknown): TokenLifetimeView {
    const clientId = clientIdFromQuery(query, this.deviceCodes)
    const seconds = this.parse(body)
    const client = this.clients.get(clientId)
    if (client === undefined) throw new NotFoundException({ error: 'unknown_client' })

    this.clients.save({ ...client, refreshTokenSeconds: seconds })
    return { client_id: clientId, refresh_token_seconds: seconds }
  }

  private parse(body: unknown): number {
    if (!isRecord(body)) throw invalid('The body must be a JSON object')
    const unknown = firstUnknownKey(body, KEYS)
    if (unknown !== undefined) throw invalid(`Unknown field: ${unknown}`)
    const seconds = body.refresh_token_seconds
    if (!isIntegerIn(seconds, { min: 1, max: REFRESH_TOKEN_SECONDS })) {
      throw invalid(`refresh_token_seconds must be an integer from 1 to ${REFRESH_TOKEN_SECONDS}`)
    }
    return seconds
  }
}
