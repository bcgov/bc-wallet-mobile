import type { Resettable } from './resettable.js'

export interface RefreshTokenRecord {
  refreshToken: string
  clientId: string
  identityId: string
  expiresAt: Date
}

export interface AccessTokenRecord {
  accessToken: string
  clientId: string
  identityId: string
  /** The access token's own `exp`. */
  expiresAt: Date
  /** When the grant that issued it ends: its refresh-token record's `expiresAt`. */
  grantExpiresAt: Date
}

export abstract class TokenStore implements Resettable {
  abstract get(refreshToken: string): RefreshTokenRecord | undefined
  abstract save(record: RefreshTokenRecord): void
  abstract delete(refreshToken: string): boolean
  abstract getAccessToken(accessToken: string): AccessTokenRecord | undefined
  abstract saveAccessToken(record: AccessTokenRecord): void
  abstract resetAll(): void
  abstract reset(clientId: string): void
}

export class InMemoryTokenStore extends TokenStore {
  private readonly tokens = new Map<string, RefreshTokenRecord>()
  private readonly accessTokens = new Map<string, AccessTokenRecord>()

  get(refreshToken: string) {
    return this.tokens.get(refreshToken)
  }

  save(record: RefreshTokenRecord) {
    this.tokens.set(record.refreshToken, record)
  }

  delete(refreshToken: string) {
    return this.tokens.delete(refreshToken)
  }

  getAccessToken(accessToken: string) {
    return this.accessTokens.get(accessToken)
  }

  saveAccessToken(record: AccessTokenRecord) {
    this.accessTokens.set(record.accessToken, record)
  }

  resetAll() {
    this.tokens.clear()
    this.accessTokens.clear()
  }

  reset(clientId: string) {
    for (const [refreshToken, record] of this.tokens) {
      if (record.clientId === clientId) this.tokens.delete(refreshToken)
    }
    for (const [accessToken, record] of this.accessTokens) {
      if (record.clientId === clientId) this.accessTokens.delete(accessToken)
    }
  }
}
