import { HttpException } from '@nestjs/common'

import type { AccessTokenRecord } from '../../../common/store/token.store.js'
import type { BearerErrorBody } from '../dto/bearer-error.dto.js'
import type { AccessTokenCheck } from '../services/bearer-auth.service.js'

export class BearerTokenError extends HttpException {
  constructor(readonly body: BearerErrorBody) {
    super(body, 401)
  }
}

export const invalidToken = () =>
  new BearerTokenError({ error: 'invalid_token', error_description: 'Invalid access token' })

export const noCredentials = () =>
  new BearerTokenError({
    error: 'unauthorized',
    error_description: 'Full authentication is required to access this resource',
  })

/** @throws BearerTokenError `unauthorized` for a missing bearer, `invalid_token` for an unknown or expired one. */
export const requireLive = (check: AccessTokenCheck): AccessTokenRecord => {
  if (check.status === 'missing') throw noCredentials()
  if (check.status === 'invalid') throw invalidToken()
  return check.record
}
