import { Injectable } from '@nestjs/common'
import type { Request } from 'express'
import { decodeJwt } from 'jose'

import { ClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { bearerToken } from '../../bearer-auth/bearer-token.js'

/**
 * Attributes a call to a client from values the caller supplies. Nothing is verified:
 * a token is only decoded, and a missing or malformed source is skipped.
 */
@Injectable()
export class ClientResolverService {
  constructor(
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore
  ) {}

  resolve(req: Request): string | undefined {
    const params = req.params as Record<string, unknown> | undefined
    // The test API carries the usercode in the path; an unknown one stays unattributed.
    const usercode = nonEmpty(params?.usercode)
    if (usercode !== undefined) return this.deviceCodes.getByUserCode(usercode)?.clientId

    return pathClient(params) ?? this.fromBodyOrBearer(req)
  }

  // A call with a client assertion is that client's call: one without an `iss` stays unattributed
  // instead of falling through to a bearer that may belong to another client.
  private fromBodyOrBearer(req: Request): string | undefined {
    const form = readableBody(req.body)
    const assertion = nonEmpty(form?.client_assertion)
    if (assertion !== undefined) return nonEmpty(form?.client_id) ?? assertionClient(assertion)
    return nonEmpty(form?.client_id) ?? this.fromBearer(req.headers.authorization)
  }

  private fromBearer(authorization: string | undefined): string | undefined {
    const token = bearerToken(authorization)
    if (token === undefined) return undefined

    const registered = this.clients.list().find((client) => client.registrationAccessToken === token)
    if (registered) return registered.clientId

    // `client_id` is the app's pre-verification JWT; the device access token carries `azp`.
    // Never `sub`: it is the user.
    const claims = claimsOf(token)
    return nonEmpty(claims?.client_id) ?? nonEmpty(claims?.azp)
  }
}

const nonEmpty = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

// The barcode lookup carries its client only in the path, read as given.
const pathClient = (params: Record<string, unknown> | undefined): string | undefined => nonEmpty(params?.client_id)

const readableBody = (body: unknown): Record<string, unknown> | undefined =>
  typeof body === 'object' && body !== null && !Buffer.isBuffer(body) ? (body as Record<string, unknown>) : undefined

const assertionClient = (assertion: unknown): string | undefined => nonEmpty(claimsOf(assertion)?.iss)

const claimsOf = (token: unknown): Record<string, unknown> | undefined => {
  if (typeof token !== 'string') return undefined
  try {
    return decodeJwt(token)
  } catch {
    return undefined
  }
}
