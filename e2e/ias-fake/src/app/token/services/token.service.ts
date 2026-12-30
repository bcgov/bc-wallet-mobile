import { randomUUID } from 'node:crypto'

import { HttpException, Injectable, Logger } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { DeviceLimitStore } from '../../../common/store/device-limit.store.js'
import { Identity, IdentityStore } from '../../../common/store/identity.store.js'
import { RefreshTokenRecord, TokenStore } from '../../../common/store/token.store.js'
import { CryptoService } from '../../crypto/services/crypto.service.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { IdTokenClaims } from '../dto/id-token-claims.dto.js'
import type { TokenError, TokenResponse } from '../dto/token-response.dto.js'
import { identityClaims } from './id-token-claims.js'

const GRANT_DEVICE_CODE = 'urn:ietf:params:oauth:grant-type:device_code'
const GRANT_REFRESH_TOKEN = 'refresh_token'

const ACCESS_TOKEN_SECONDS = 3600
export const REFRESH_TOKEN_SECONDS = 157_680_000
// The app's IAS_SCOPE.
const SCOPE = 'openid profile email address offline_access'

type Form = Record<string, unknown>

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

// A missing parameter prints as `null` in the message.
const printed = (value: unknown): string => (typeof value === 'string' ? value : 'null')

const tokenError = (status: number, error: string, errorDescription: string): HttpException =>
  new HttpException({ error, error_description: errorDescription } satisfies TokenError, status)

const badClientCredentials = () => tokenError(401, 'invalid_client', 'Bad client credentials')

// One clock reading and one grant record per issue, so no time or token is derived twice.
type Issuance = {
  req: Request
  client: ClientRegistration
  identity: Identity
  grant: RefreshTokenRecord
  now: number
}

const invalidDeviceCode = (presented: unknown) =>
  tokenError(400, 'invalid_grant', `Invalid device code: ${printed(presented)}`)

const invalidRefreshToken = (presented: unknown) =>
  tokenError(401, 'invalid_token', `Invalid refresh token: ${printed(presented)}`)

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name)

  constructor(
    private readonly crypto: CryptoService,
    private readonly urls: PublicUrlService,
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly identities: IdentityStore,
    private readonly tokens: TokenStore,
    private readonly registrations: DeviceRegistrationsService,
    private readonly deviceLimits: DeviceLimitStore
  ) {}

  async exchange(req: Request, body: Form | undefined): Promise<TokenResponse> {
    const form: Form = body ?? {}
    const client = this.authenticate(form)

    const grantType = text(form.grant_type)
    if (grantType === undefined) throw tokenError(400, 'invalid_request', 'Missing grant type')
    if (grantType === GRANT_DEVICE_CODE) return this.deviceCodeGrant(req, client, form)
    if (grantType === GRANT_REFRESH_TOKEN) return this.refreshTokenGrant(req, client, form)
    throw tokenError(400, 'unsupported_grant_type', `Unsupported grant type: ${grantType}`)
  }

  // Form client_id, then the assertion's iss or sub. A sub-only assertion authenticates here, though the scenario resolver leaves the call unattributed.
  private authenticate(form: Form): ClientRegistration {
    const assertion = this.crypto.decodeClientAssertion(text(form.client_assertion) ?? '')
    const clientId = text(form.client_id) ?? assertion?.clientId
    if (clientId === undefined) throw badClientCredentials()

    const client = this.clients.get(clientId)
    if (client) return client
    if (assertion) throw tokenError(401, 'unauthorized', `Could not find client: ${clientId}`)
    throw badClientCredentials()
  }

  private async deviceCodeGrant(req: Request, client: ClientRegistration, form: Form): Promise<TokenResponse> {
    const record = this.ownedDeviceCode(client, form.device_code)
    this.rejectPendingOrDeclined(record)
    const identity = this.approvedIdentity(record)

    const now = Math.floor(Date.now() / 1000)
    const exp = now + (client.refreshTokenSeconds ?? REFRESH_TOKEN_SECONDS)
    const refreshToken = await this.orServerError(client.clientId, () =>
      this.crypto.signUnfaulted({ exp, jti: randomUUID() })
    )
    const grant: RefreshTokenRecord = {
      refreshToken,
      clientId: client.clientId,
      identityId: identity.id,
      expiresAt: new Date(exp * 1000),
    }
    const issuance: Issuance = { req, client, identity, grant, now }
    const response = await this.respond(issuance)
    this.tokens.save(grant)
    this.recordAccessToken({ ...issuance, accessToken: response.access_token })
    return response
  }

  private ownedDeviceCode(client: ClientRegistration, presented: unknown): DeviceCodeRecord {
    const deviceCode = text(presented)
    const record = deviceCode === undefined ? undefined : this.deviceCodes.get(deviceCode)
    if (record?.clientId !== client.clientId) throw invalidDeviceCode(presented)
    return record
  }

  private rejectPendingOrDeclined(record: DeviceCodeRecord): void {
    if (record.status === DeviceCodeStatus.Pending) {
      throw tokenError(400, 'authorization_pending', `Authorization pending for code ${record.deviceCode}`)
    }
    const declineMessage = text(record.userMessage)
    if (record.status === DeviceCodeStatus.Denied && declineMessage !== undefined) {
      throw tokenError(400, 'invalid_grant', declineMessage)
    }
  }

  private approvedIdentity(record: DeviceCodeRecord): Identity {
    const identity = record.status === DeviceCodeStatus.Approved ? this.identityOf(record.identityId) : undefined
    if (identity === undefined) throw invalidDeviceCode(record.deviceCode)
    return identity
  }

  private async refreshTokenGrant(req: Request, client: ClientRegistration, form: Form): Promise<TokenResponse> {
    const grant = this.ownedGrant(client, form.refresh_token)
    const identity = this.identityOf(grant.identityId)
    if (identity === undefined) throw invalidRefreshToken(grant.refreshToken)

    const issuance: Issuance = { req, client, identity, grant, now: Math.floor(Date.now() / 1000) }
    const response = await this.respond(issuance)
    this.recordAccessToken({ ...issuance, accessToken: response.access_token })
    this.registrations.completeNewest(client.clientId)
    return response
  }

  private ownedGrant(client: ClientRegistration, presented: unknown): RefreshTokenRecord {
    const refreshToken = text(presented)
    const grant = refreshToken === undefined ? undefined : this.tokens.get(refreshToken)
    // An expired token answers as an unknown one, before the owner check.
    if (grant === undefined || Date.now() > grant.expiresAt.getTime()) throw invalidRefreshToken(presented)
    if (grant.clientId !== client.clientId) {
      throw tokenError(401, 'invalid_client', 'Client does not own the presented refresh token')
    }
    return grant
  }

  private recordAccessToken(issued: Issuance & { accessToken: string }): void {
    this.tokens.saveAccessToken({
      accessToken: issued.accessToken,
      clientId: issued.client.clientId,
      identityId: issued.identity.id,
      expiresAt: new Date((issued.now + ACCESS_TOKEN_SECONDS) * 1000),
      grantExpiresAt: issued.grant.expiresAt,
    })
  }

  private identityOf(identityId: string | undefined): Identity | undefined {
    return identityId === undefined ? undefined : this.identities.get(identityId)
  }

  private activeDevicesCount(identityId: string, now: Date): number {
    return this.registrations
      .devicesOf(identityId)
      .filter((client) => this.registrations.effectiveStatus(client, now) === MobileAppStatus.Activated).length
  }

  /** Builds the whole response before any store is written, so a signing or encryption failure changes nothing. */
  private async respond({ req, client, identity, grant, now }: Issuance): Promise<TokenResponse> {
    const { clientId } = client
    const iss = this.urls.urlFor(req, '/device/')
    const exp = now + ACCESS_TOKEN_SECONDS
    const idTokenClaims: IdTokenClaims = {
      iat: now,
      exp,
      iss,
      sub: clientId,
      aud: clientId,
      jti: randomUUID(),
      kid: this.crypto.jwks().keys[0].kid,
      ...identityClaims(
        identity,
        client.createdAt,
        { count: this.activeDevicesCount(identity.id, new Date(now * 1000)), limit: this.deviceLimits.get() },
        client.mobileApp
      ),
    }
    return this.orServerError(clientId, async () => {
      const accessToken = await this.crypto.sign({
        azp: clientId,
        iss,
        iat: now,
        exp,
        sub: clientId,
        jti: randomUUID(),
      })
      const idToken = await this.crypto.signAndEncryptFor(clientId, idTokenClaims)
      return {
        access_token: accessToken,
        token_type: 'Bearer',
        refresh_token: grant.refreshToken,
        expires_in: ACCESS_TOKEN_SECONDS,
        scope: SCOPE,
        id_token: idToken,
      }
    })
  }

  private async orServerError<T>(clientId: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      this.logger.error(`POST /device/token for ${clientId}: ${error instanceof Error ? error.message : String(error)}`)
      throw tokenError(500, 'server_error', 'server_error')
    }
  }
}
