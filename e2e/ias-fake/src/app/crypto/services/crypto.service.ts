import type { KeyObject } from 'node:crypto'
import { createPrivateKey } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import type { JWTPayload } from 'jose'
import { decodeJwt, SignJWT } from 'jose'

import { ClientStore } from '../../../common/store/client.store.js'
import type { ClientAssertionClaims } from '../dto/client-assertion.dto.js'
import type { Jwks } from '../dto/jwks.dto.js'
import { SIGNING_KEY_ID, SIGNING_PRIVATE_JWK } from '../keys/signing-key.js'
import { CryptoFaultService } from './crypto-fault.service.js'
import { encryptJwe } from './jwe.js'
import { isNonEmptyString, recipientKeyFor } from './recipient-key.js'

@Injectable()
export class CryptoService {
  private readonly signingKey = createPrivateKey({ key: SIGNING_PRIVATE_JWK, format: 'jwk' })

  constructor(
    private readonly clients: ClientStore,
    private readonly faults: CryptoFaultService
  ) {}

  jwks(): Jwks {
    const { n, e } = SIGNING_PRIVATE_JWK
    return { keys: [{ kty: 'RSA', e: e ?? '', kid: SIGNING_KEY_ID, alg: 'RS512', n: n ?? '' }] }
  }

  /** Signs `claims` as given; callers own iss, aud, iat, exp and jti. */
  sign(claims: JWTPayload): Promise<string> {
    return this.signJws(this.faults.signedClaims(claims))
  }

  /** Signs `claims` as given, outside the fault hooks, so no `claims` fault edits the token. */
  signUnfaulted(claims: JWTPayload): Promise<string> {
    return this.signJws(claims)
  }

  private signJws(claims: JWTPayload, key: KeyObject = this.signingKey, kid = SIGNING_KEY_ID): Promise<string> {
    return new SignJWT(claims).setProtectedHeader({ kid, alg: 'RS512' }).sign(key)
  }

  /**
   * Wraps a signed token in a JWE for the client's registered keys[0].
   * @throws Error when the client has no usable keys[0]; it never falls through to keys[1].
   */
  encryptFor(clientId: string, jws: string): string {
    const registeredKeys = this.clients.get(clientId)?.jwks.keys ?? []
    const device = recipientKeyFor(clientId, registeredKeys)
    const registeredKids = registeredKeys.map((key) => key.kid).filter(isNonEmptyString)
    const recipient = this.faults.recipient(device.key, device.kid, registeredKids)
    try {
      const jwe = encryptJwe(jws, recipient.key, {
        alg: 'RSA1_5',
        enc: 'A256CBC-HS512',
        cty: 'JWT',
        kid: recipient.kid,
      })
      return this.faults.sealed(jwe, jws)
    } catch (cause) {
      throw new Error(`Client ${clientId}: encrypting for kid ${device.kid} failed`, { cause })
    }
  }

  async signAndEncryptFor(clientId: string, claims: JWTPayload): Promise<string> {
    return this.encryptFor(
      clientId,
      await this.faults.inner(claims, (inner, key, kid) => this.signJws(inner, key, kid))
    )
  }

  /** Reads the claims of a private_key_jwt assertion without verifying anything. */
  decodeClientAssertion(assertion: string): ClientAssertionClaims | undefined {
    let claims: JWTPayload
    try {
      claims = decodeJwt(assertion)
    } catch {
      return undefined
    }
    const clientId = [claims.iss, claims.sub].find(isNonEmptyString)
    if (clientId === undefined) {
      return undefined
    }
    return typeof claims.code === 'string' ? { clientId, code: claims.code } : { clientId }
  }
}
