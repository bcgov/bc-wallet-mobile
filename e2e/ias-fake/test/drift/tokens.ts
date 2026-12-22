import type { KeyObject } from 'node:crypto'

import type { JSONWebKeySet, JWTPayload } from 'jose'
import { createLocalJWKSet, jwtVerify } from 'jose'

import { decryptJwe } from '../crypto/decrypt-jwe.js'

/** An RS512 JWS, verified against `keys[0]` of the published set only: the app's fetchJwkFromNetwork takes no other. */
export const signedClaims = async (jws: string, published: JSONWebKeySet): Promise<JWTPayload> =>
  (await jwtVerify(jws, createLocalJWKSet({ keys: published.keys.slice(0, 1) }), { algorithms: ['RS512'] })).payload

/** The id_token and the userinfo body: an RSA1_5 / A256CBC-HS512 JWE around an RS512 JWS. */
export const encryptedClaims = async (
  jwe: string,
  privateKey: KeyObject,
  published: JSONWebKeySet
): Promise<JWTPayload> => {
  const { header, plaintext } = decryptJwe(jwe, privateKey)
  if (header.alg !== 'RSA1_5' || header.enc !== 'A256CBC-HS512') {
    throw new Error(
      `Expected a JWE with alg RSA1_5 and enc A256CBC-HS512, got ${String(header.alg)} and ${String(header.enc)}`
    )
  }
  return signedClaims(plaintext, published)
}
