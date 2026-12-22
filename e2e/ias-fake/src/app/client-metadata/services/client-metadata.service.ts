import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { requireLive } from '../../bearer-auth/errors/bearer-token.error.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import type { ClientMetadataResponse } from '../dto/client-metadata.dto.js'
import { clientList } from './client-list.js'

@Injectable()
export class ClientMetadataService {
  constructor(
    private readonly urls: PublicUrlService,
    private readonly bearer: BearerAuthService
  ) {}

  /** @throws BearerTokenError when the bearer token is missing, was not issued by this fake, or is past its expiry. */
  clients(req: Request): ClientMetadataResponse {
    requireLive(this.bearer.accessToken(req.headers.authorization))
    return { clients: clientList((path) => this.urls.urlFor(req, path)) }
  }
}
