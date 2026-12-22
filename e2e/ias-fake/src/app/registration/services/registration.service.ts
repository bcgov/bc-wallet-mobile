import { randomUUID } from 'node:crypto'

import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import type { ClientRegistration } from '../../../common/store/client.store.js'
import { ClientStore } from '../../../common/store/client.store.js'
import { StoreResetService } from '../../../common/store/store-reset.service.js'
import { isRecord } from '../../../common/type-guards/is-record.js'
import { bearerToken } from '../../bearer-auth/bearer-token.js'
import { CryptoService } from '../../crypto/services/crypto.service.js'
import { ScenariosService } from '../../scenarios/services/scenarios.service.js'
import type { DevicePolicy, RegistrationError, RegistrationResponse } from '../dto/registration.dto.js'

export const DEVICE_POLICY: DevicePolicy = {
  redirect_uris: ['http://localhost:8080/cb'],
  token_endpoint_auth_method: 'private_key_jwt',
  scope: 'openid profile address offline_access email',
  grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:device_code'],
  response_types: ['code', 'device_code'],
  request_object_signing_alg: 'RS512',
  userinfo_signed_response_alg: 'RS512',
  userinfo_encrypted_response_alg: 'RSA1_5',
  userinfo_encrypted_response_enc: 'A256CBC-HS512',
  id_token_signed_response_alg: 'RS512',
  id_token_encrypted_response_alg: 'RSA1_5',
  id_token_encrypted_response_enc: 'A256CBC-HS512',
  token_endpoint_auth_signing_alg: 'RS512',
  default_max_age: 0,
  require_auth_time: true,
  default_acr_values: ['urn:oasis:names:tc:SAML:2.0:ac:classes:Smartcard'],
}

// Caps the total at 3, but never drops a submitted key.
export const MAX_REGISTERED_KEYS = 3

const isNonBlankString = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

// bearerToken never yields an empty string, so a pending record cannot be authorised.
const PENDING_TOKEN = ''

/** Submitted keys first and untouched, then stored keys with another kid, newest first. */
export const mergeKeys = (
  submitted: Record<string, unknown>[],
  stored: Record<string, unknown>[]
): Record<string, unknown>[] => {
  const seenKids = new Set(submitted.map((key) => key.kid).filter(isNonBlankString))
  const carried = stored.filter((key) => {
    if (!isNonBlankString(key.kid) || seenKids.has(key.kid)) return false
    seenKids.add(key.kid)
    return true
  })
  return [...submitted, ...carried].slice(0, Math.max(submitted.length, MAX_REGISTERED_KEYS))
}

export const submittedKeys = (body: unknown): Record<string, unknown>[] => {
  const keys = isRecord(body) && isRecord(body.jwks) ? body.jwks.keys : undefined
  if (!Array.isArray(keys) || !keys.every(isRecord)) {
    throw new BadRequestException({
      error: 'invalid_client_metadata',
      error_description: 'jwks.keys must be an array of JWK objects',
    } satisfies RegistrationError)
  }
  return keys
}

const couldNotFindClient = (clientId: string) =>
  new UnauthorizedException({
    error: 'unauthorized',
    error_description: `Could not find client: ${clientId}`,
  } satisfies RegistrationError)

const holdsToken = (client: ClientRegistration, presented: string | undefined): boolean =>
  presented !== undefined && client.registrationAccessToken === presented

const metadataFrom = (body: unknown): Record<string, unknown> => {
  if (!isRecord(body)) return {}
  return {
    ...(typeof body.client_name === 'string' ? { client_name: body.client_name } : {}),
    ...(Object.hasOwn(body, 'device_info') ? { device_info: body.device_info } : {}),
  }
}

@Injectable()
export class RegistrationService {
  constructor(
    private readonly clients: ClientStore,
    private readonly stores: StoreResetService,
    private readonly crypto: CryptoService,
    private readonly urls: PublicUrlService,
    private readonly scenarios: ScenariosService
  ) {}

  async register(req: Request, body: unknown, now = new Date()): Promise<RegistrationResponse> {
    const keys = submittedKeys(body)
    const clientId = randomUUID()
    const pending: ClientRegistration = {
      clientId,
      registrationAccessToken: PENDING_TOKEN,
      jwks: { keys },
      createdAt: now,
      metadata: { ...structuredClone(DEVICE_POLICY), ...metadataFrom(body) },
    }
    // Saved before signing so a reset or DELETE that lands meanwhile removes it; the reset then wins.
    this.clients.save(pending)
    let registrationAccessToken: string
    try {
      registrationAccessToken = await this.mintToken(req, clientId, now)
    } catch (error) {
      this.clients.delete(clientId)
      throw error
    }
    const client = { ...pending, registrationAccessToken }
    if (this.clients.get(clientId)?.registrationAccessToken === PENDING_TOKEN) this.clients.save(client)
    return this.view(req, client)
  }

  read(req: Request, clientId: string): RegistrationResponse {
    return this.view(req, this.authorise(req, clientId))
  }

  async update(req: Request, clientId: string, body: unknown, now = new Date()): Promise<RegistrationResponse> {
    const presented = this.authorise(req, clientId).registrationAccessToken
    const keys = submittedKeys(body)
    const registrationAccessToken = await this.mintToken(req, clientId, now)

    // Signing is async, so a DELETE, a reset or another PUT can land first. Nothing awaits between
    // this re-check and the save.
    const current = this.clients.get(clientId)
    if (current?.registrationAccessToken !== presented) throw couldNotFindClient(clientId)
    const client: ClientRegistration = {
      ...current,
      registrationAccessToken,
      jwks: { keys: mergeKeys(keys, current.jwks.keys) },
      metadata: { ...current.metadata, ...metadataFrom(body) },
    }
    this.clients.save(client)
    return this.view(req, client)
  }

  remove(req: Request, clientId: string): void {
    this.authorise(req, clientId)
    this.scenarios.endHeldCalls(clientId)
    this.stores.reset(clientId)
  }

  private authorise(req: Request, clientId: string): ClientRegistration {
    const client = this.clients.get(clientId)
    const presented = bearerToken(req.headers.authorization)
    if (client === undefined || !holdsToken(client, presented)) throw couldNotFindClient(clientId)
    return client
  }

  private mintToken(req: Request, clientId: string, now: Date): Promise<string> {
    return this.crypto.sign({
      aud: clientId,
      iss: this.urls.urlFor(req, '/device/'),
      iat: Math.floor(now.getTime() / 1000),
      jti: randomUUID(),
    })
  }

  private view(req: Request, client: ClientRegistration): RegistrationResponse {
    const clientName = client.metadata.client_name
    return {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
      registration_access_token: client.registrationAccessToken,
      registration_client_uri: this.urls.urlFor(req, `/device/register/${client.clientId}`),
      ...structuredClone(DEVICE_POLICY),
      ...(typeof clientName === 'string' ? { client_name: clientName } : {}),
      jwks: client.jwks,
    }
  }
}
