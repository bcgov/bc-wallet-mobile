/** The five members of the app's JWK type; iOS rejects a key missing any of them. */
export type ServerJwk = { kty: 'RSA'; e: string; kid: string; alg: 'RS512'; n: string }

export type Jwks = { keys: ServerJwk[] }
