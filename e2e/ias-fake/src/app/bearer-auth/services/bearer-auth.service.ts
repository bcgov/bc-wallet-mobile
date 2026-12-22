import { Injectable } from '@nestjs/common'

import { AccessTokenRecord, TokenStore } from '../../../common/store/token.store.js'
import { bearerToken } from '../bearer-token.js'

export type AccessTokenCheck =
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'live'; record: AccessTokenRecord }

@Injectable()
export class BearerAuthService {
  constructor(private readonly tokens: TokenStore) {}

  /** A lookup of a value this fake issued, not verification: the bearer is never decoded. */
  accessToken(authorization: string | undefined): AccessTokenCheck {
    const value = bearerToken(authorization)
    if (value === undefined) return { status: 'missing' }
    const record = this.tokens.getAccessToken(value)
    if (record === undefined || record.expiresAt.getTime() <= Date.now()) return { status: 'invalid' }
    return { status: 'live', record }
  }
}
