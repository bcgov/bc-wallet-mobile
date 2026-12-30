import { AsyncLocalStorage } from 'node:async_hooks'
import type { KeyObject } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import type { JWTPayload } from 'jose'
import { UnsecuredJWT } from 'jose'
import { map, Observable } from 'rxjs'

import { isRecord } from '../../../common/type-guards/is-record.js'
import type { CryptoFaultDto } from '../dto/crypto-fault.dto.js'
import type { Jwks, ServerJwk } from '../dto/jwks.dto.js'
import { rogueJwksKey, rogueSignerKey } from '../keys/rogue-keys.js'

type Signer = (claims: JWTPayload, key?: KeyObject, kid?: string) => Promise<string>
type ClaimsFault = Extract<CryptoFaultDto, { kind: 'claims' }>

const UNKNOWN_KID = 'ias-fake-unknown-kid'

const flipFirstBit = (segment: string): string => {
  const bytes = Buffer.from(segment, 'base64url')
  bytes[0] ^= 0x01
  return bytes.toString('base64url')
}

const editClaims = (claims: JWTPayload, { set = {}, remove = [], exp_in: expIn }: ClaimsFault): JWTPayload => {
  const edited: JWTPayload = { ...claims, ...set }
  if (expIn !== undefined && typeof edited.iat === 'number') edited.exp = edited.iat + expIn
  for (const name of remove) delete edited[name]
  return edited
}

const rogueJwk = (): ServerJwk => {
  const { kid, publicKey } = rogueJwksKey()
  const { n, e } = publicKey.export({ format: 'jwk' })
  return { kty: 'RSA', e: e ?? '', kid, alg: 'RS512', n: n ?? '' }
}

/**
 * The hooks `CryptoService` consults, so the code that issues tokens carries no fault branches.
 * Every hook is the identity unless the active fault is the kind it serves.
 */
@Injectable()
export class CryptoFaultService {
  private readonly active = new AsyncLocalStorage<CryptoFaultDto>()

  /** Runs the handler with `fault` in force, then applies the response-level faults. */
  around(fault: CryptoFaultDto, next: () => Observable<unknown>): Observable<unknown> {
    // Subscribing inside `run` keeps the fault in scope however Nest captures the async context.
    return new Observable((subscriber) =>
      this.active.run(fault, () =>
        next()
          .pipe(map((body) => this.transform(fault, body)))
          .subscribe(subscriber)
      )
    )
  }

  signedClaims(claims: JWTPayload): JWTPayload {
    const fault = this.active.getStore()
    return fault?.kind === 'claims' && fault.target === 'signed' ? editClaims(claims, fault) : claims
  }

  inner(claims: JWTPayload, sign: Signer): Promise<string> {
    const fault = this.active.getStore()
    switch (fault?.kind) {
      case 'claims':
        return sign(fault.target === 'signed' ? claims : editClaims(claims, fault))
      case 'jws_wrong_key': {
        const { privateKey, kid } = rogueSignerKey()
        return sign(claims, privateKey, kid)
      }
      case 'jws_alg_none':
        return Promise.resolve(new UnsecuredJWT(claims).encode())
      case 'jwe_unsigned_claims': {
        // Only a signed token carries the kid claim.
        const { kid: _kid, ...unsigned } = claims
        return Promise.resolve(JSON.stringify(unsigned))
      }
      default:
        return sign(claims)
    }
  }

  recipient(key: KeyObject, kid: string, registeredKids: readonly string[]): { key: KeyObject; kid: string } {
    switch (this.active.getStore()?.kind) {
      case 'jwe_wrong_key':
        return { key: rogueJwksKey().publicKey, kid }
      case 'jwe_wrong_kid': {
        let unknownKid = UNKNOWN_KID
        let suffix = 2
        while (registeredKids.includes(unknownKid)) unknownKid = `${UNKNOWN_KID}-${suffix++}`
        return { key, kid: unknownKid }
      }
      default:
        return { key, kid }
    }
  }

  sealed(jwe: string, inner: string): string {
    const [header, encryptedKey, iv, ciphertext, tag] = jwe.split('.') as [string, string, string, string, string]
    switch (this.active.getStore()?.kind) {
      case 'jwe_bad_tag':
        return [header, encryptedKey, iv, ciphertext, flipFirstBit(tag)].join('.')
      case 'jwe_bad_ciphertext':
        return [header, encryptedKey, iv, flipFirstBit(ciphertext), tag].join('.')
      case 'jwe_plain_jws':
        return inner
      default:
        return jwe
    }
  }

  private transform(fault: CryptoFaultDto, body: unknown): unknown {
    if (fault.kind === 'jwks_other_key') return withRogueFirstKey(body as Jwks)
    if (fault.kind === 'registration_other_modulus') return withRogueModulus(body)
    return body
  }
}

const withRogueFirstKey = (jwks: Jwks): Jwks => ({ ...jwks, keys: [rogueJwk(), ...jwks.keys] })

// Builds new objects: the registration view returns the stored client.jwks by reference.
const withRogueModulus = (body: unknown): unknown => {
  if (!isRecord(body) || !isRecord(body.jwks) || !Array.isArray(body.jwks.keys)) return body
  const { n } = rogueJwk()
  const keys = (body.jwks.keys as unknown[]).map((key) => (isRecord(key) ? { ...key, n } : key))
  return { ...body, jwks: { ...body.jwks, keys } }
}
