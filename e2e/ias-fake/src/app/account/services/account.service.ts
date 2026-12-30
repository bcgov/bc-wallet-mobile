import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { ClientStore } from '../../../common/store/client.store.js'
import type { AccessTokenRecord } from '../../../common/store/token.store.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { DeviceRow } from '../dto/device-row.dto.js'
import { AccountUnauthorizedError } from '../errors/account-unauthorized.error.js'
import { accountPage, devicesPage } from './account-pages.js'

@Injectable()
export class AccountService {
  constructor(
    private readonly clients: ClientStore,
    private readonly bearer: BearerAuthService,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  accountPage(): string {
    return accountPage()
  }

  /** @throws AccountUnauthorizedError when the bearer is missing, was not issued by this fake, or is past its expiry. */
  devicesPage(req: Request): string {
    return devicesPage(this.devicesOf(this.authenticate(req)))
  }

  // A registration delete landing while a token is issued leaves a stored token whose client is gone.
  private authenticate(req: Request): AccessTokenRecord {
    const check = this.bearer.accessToken(req.headers.authorization)
    if (check.status === 'live' && this.clients.get(check.record.clientId) !== undefined) return check.record
    throw new AccountUnauthorizedError()
  }

  private devicesOf({ identityId, clientId }: AccessTokenRecord): DeviceRow[] {
    const now = new Date()
    return this.registrations.devicesOf(identityId).map((client) => ({
      nickname: typeof client.metadata.client_name === 'string' ? client.metadata.client_name : undefined,
      setUpOn: client.createdAt,
      status: this.registrations.effectiveStatus(client, now),
      expiresOn: client.mobileApp?.expiresAt,
      current: client.clientId === clientId,
    }))
  }
}
