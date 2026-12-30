import { randomUUID } from 'node:crypto'

import { Inject, Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { PairingCodeStore } from '../../../common/store/pairing-code.store.js'
import { clientIdFromQuery } from '../../bearer-auth/client-selector.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import type { PairingCodeIssued, PairingLoginResponse } from '../dto/pairing.dto.js'
import { CardtapError } from '../errors/cardtap.error.js'
import { readChallenge } from './pairing-assertion.js'
import { newPairingCode } from './pairing-code.js'
import { alphaService, type ClientList } from './pairing-service-entry.js'

export const PAIRING_CLIENTS = Symbol('PAIRING_CLIENTS')

const LOCAL_APP_SWITCH = 'local_app_switch'

@Injectable()
export class PairingService {
  constructor(
    private readonly urls: PublicUrlService,
    private readonly codes: PairingCodeStore,
    private readonly bearer: BearerAuthService,
    private readonly deviceCodes: DeviceCodeStore,
    @Inject(PAIRING_CLIENTS) private readonly clients: ClientList
  ) {}

  /** @throws BadRequestException unless exactly one of `client_id` and `usercode` is given; NotFoundException for an unknown usercode. */
  issue(req: Request, query: unknown): PairingCodeIssued {
    const clientId = clientIdFromQuery(query, this.deviceCodes)
    const service = this.service(req)
    const code = newPairingCode((candidate) => this.codes.get(candidate) !== undefined)
    this.codes.save({ code, transactionId: randomUUID(), clientId })
    return { pairing_code: code, client_ref_id: service.client_ref_id, client_name: service.client_name }
  }

  /**
   * A code is single use and any client may redeem it.
   * @throws CardtapError 401 without a live access token or a `challenge` claim, 400 for an unreadable assertion, 404 for an unknown or spent code.
   */
  login(req: Request, body: unknown, now = new Date()): PairingLoginResponse {
    this.authenticate(req)
    const { challenge, challengeSource } = readChallenge(body)
    const record = this.codes.get(challenge.toUpperCase())
    if (record === undefined) throw new CardtapError(404)

    const response: PairingLoginResponse = {
      transaction_id: record.transactionId,
      ...this.service(req),
      usage_date: now.toISOString().slice(0, -1),
      ...(challengeSource === LOCAL_APP_SWITCH && { redirect_uri: this.urls.urlFor(req, '/login/entry') }),
    }
    this.codes.delete(record.code)
    return response
  }

  /** The fake keeps no pairings, so there is nothing to forget. */
  forget(req: Request): void {
    this.authenticate(req)
  }

  private authenticate(req: Request): void {
    if (this.bearer.accessToken(req.headers.authorization).status !== 'live') throw new CardtapError(401)
  }

  private service(req: Request) {
    return alphaService(this.clients, (path) => this.urls.urlFor(req, path))
  }
}
