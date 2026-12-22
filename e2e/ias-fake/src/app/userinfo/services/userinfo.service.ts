import { randomUUID } from 'node:crypto'

import { HttpException, Injectable, Logger } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { ClientRegistration, ClientStore } from '../../../common/store/client.store.js'
import { Identity, IdentityStore } from '../../../common/store/identity.store.js'
import { invalidToken, requireLive } from '../../bearer-auth/errors/bearer-token.error.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import { CryptoService } from '../../crypto/services/crypto.service.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import { PLACEHOLDER_JPEG } from '../assets/placeholder-picture.js'
import type { UserinfoClaims } from '../dto/userinfo-claims.dto.js'
import { userinfoIdentityClaims } from './userinfo-claims.js'

@Injectable()
export class UserinfoService {
  private readonly logger = new Logger(UserinfoService.name)

  constructor(
    private readonly crypto: CryptoService,
    private readonly urls: PublicUrlService,
    private readonly clients: ClientStore,
    private readonly identities: IdentityStore,
    private readonly bearer: BearerAuthService,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  /** @throws BearerTokenError when the bearer token is missing, was not issued by this fake, or is past its expiry. */
  async userinfo(req: Request): Promise<string> {
    const { client, identity, grantExpiresAt } = this.authenticate(req)
    const claims: UserinfoClaims = {
      sub: client.clientId,
      aud: client.clientId,
      iss: this.urls.urlFor(req, '/device/'),
      iat: Math.floor(Date.now() / 1000),
      jti: randomUUID(),
      ...userinfoIdentityClaims(identity, {
        pictureUrl: this.urls.urlFor(req, '/device/picture'),
        deviceExpiry: client.mobileApp?.expiresAt ?? grantExpiresAt,
        email: this.registrations.confirmedEmail(client.clientId, identity),
      }),
    }
    try {
      return await this.crypto.signAndEncryptFor(client.clientId, claims)
    } catch (error) {
      this.logger.error(
        `GET /device/userinfo for ${client.clientId}: ${error instanceof Error ? error.message : String(error)}`
      )
      throw new HttpException({ error: 'server_error', error_description: 'server_error' }, 500)
    }
  }

  /** @throws BearerTokenError as `userinfo` does. */
  picture(req: Request): Buffer {
    this.authenticate(req)
    return PLACEHOLDER_JPEG
  }

  private authenticate(req: Request): { client: ClientRegistration; identity: Identity; grantExpiresAt: Date } {
    const record = requireLive(this.bearer.accessToken(req.headers.authorization))
    const client = this.clients.get(record.clientId)
    const identity = this.identities.get(record.identityId)
    if (client === undefined || identity === undefined) throw invalidToken()
    return { client, identity, grantExpiresAt: record.grantExpiresAt }
  }
}
