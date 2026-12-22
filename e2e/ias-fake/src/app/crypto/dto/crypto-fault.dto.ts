/** `encrypted` is the id_token and userinfo; `signed` is the access token and the registration access token. */
export type ClaimsTarget = 'encrypted' | 'signed'

/** A fault applied inside the crypto module while the real handler runs. */
export type CryptoFaultDto =
  | { kind: 'jwe_bad_tag' }
  | { kind: 'jwe_bad_ciphertext' }
  | { kind: 'jwe_wrong_key' }
  | { kind: 'jwe_wrong_kid' }
  | { kind: 'jwe_plain_jws' }
  | { kind: 'jws_wrong_key' }
  | { kind: 'jws_alg_none' }
  | { kind: 'jwe_unsigned_claims' }
  | { kind: 'claims'; target?: ClaimsTarget; set?: Record<string, unknown>; remove?: string[]; exp_in?: number }
  | { kind: 'jwks_other_key' }
  | { kind: 'registration_other_modulus' }
