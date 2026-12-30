import { IasRoute } from '../../../common/route-name/route-name.decorator.js'
import { isRecord } from '../../../common/type-guards/is-record.js'
import type { ClaimsTarget, CryptoFaultDto } from '../dto/crypto-fault.dto.js'

export class CryptoFaultRejected extends Error {}

type Kind = CryptoFaultDto['kind']

const TOKEN_OR_USERINFO: readonly string[] = [IasRoute.Token, IasRoute.Userinfo]
const REGISTRATION: readonly string[] = [IasRoute.Register, IasRoute.RegisterUpdate]

const CLAIMS_ROUTES: Readonly<Record<ClaimsTarget, readonly string[]>> = {
  encrypted: TOKEN_OR_USERINFO,
  signed: [IasRoute.Token, ...REGISTRATION],
}

/** Where each kind can fire. `claims` is further narrowed by its target. */
const KIND_ROUTES: Readonly<Record<Kind, readonly string[]>> = {
  jwe_bad_tag: TOKEN_OR_USERINFO,
  jwe_bad_ciphertext: TOKEN_OR_USERINFO,
  jwe_wrong_key: TOKEN_OR_USERINFO,
  jwe_wrong_kid: TOKEN_OR_USERINFO,
  jwe_plain_jws: TOKEN_OR_USERINFO,
  jws_wrong_key: TOKEN_OR_USERINFO,
  jws_alg_none: TOKEN_OR_USERINFO,
  jwe_unsigned_claims: [IasRoute.Token],
  claims: [...new Set(Object.values(CLAIMS_ROUTES).flat())],
  jwks_other_key: [IasRoute.Jwks],
  registration_other_modulus: [IasRoute.Register, IasRoute.RegisterRead, IasRoute.RegisterUpdate],
}

const CLAIMS_FIELDS = new Set(['kind', 'target', 'set', 'remove', 'exp_in'])

// A minted iat is the current time in seconds, so iat + exp_in stays an exact integer under this cap.
const MAX_EXP_IN_SECONDS = 315_360_000

// Both signed tokens carry a jti, and it keeps two tokens minted in the same second distinct. Later calls are
// attributed to a client from the bearer's client_id or azp, so a rewritten one would fire another client's scenarios.
// The app takes its client id from the registration token's aud (registration-token.ts:36-46), so that one stays too.
const PROTECTED_SIGNED_CLAIMS: Readonly<Record<string, readonly string[]>> = {
  [IasRoute.Token]: ['jti', 'azp', 'client_id'],
  [IasRoute.Register]: ['jti', 'aud', 'azp', 'client_id'],
  [IasRoute.RegisterUpdate]: ['jti', 'aud', 'azp', 'client_id'],
}

export const CRYPTO_FAULT_KINDS = Object.keys(KIND_ROUTES) as Kind[]

export const isCryptoFaultKind = (kind: unknown): kind is Kind =>
  typeof kind === 'string' && Object.hasOwn(KIND_ROUTES, kind)

const reject = (message: string): never => {
  throw new CryptoFaultRejected(message)
}

const requireRoute = ({ label, accepted, route }: { label: string; accepted: readonly string[]; route: string }) => {
  if (!accepted.includes(route)) reject(`fault ${label} is not for route ${route} (routes: ${accepted.join(', ')})`)
}

const parseTarget = (target: unknown): ClaimsTarget => {
  if (target === undefined) return 'encrypted'
  if (target === 'encrypted' || target === 'signed') return target
  return reject('claims target must be "encrypted" or "signed"')
}

const parseSet = (set: unknown): Record<string, unknown> => {
  if (set === undefined) return {}
  if (!isRecord(set)) return reject('claims set must be an object')
  if (Object.keys(set).includes('')) reject('claims set names must be non-empty')
  return set
}

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

const parseRemove = (remove: unknown): string[] => {
  if (remove === undefined) return []
  if (!Array.isArray(remove) || !remove.every(isNonEmptyString)) {
    return reject('claims remove must be an array of non-empty strings')
  }
  return remove
}

// Number.isSafeInteger does not narrow, so the typeof check comes first.
const isSafeIntegerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max

const parseExpIn = (value: unknown): number | undefined => {
  if (value === undefined) return undefined
  if (!isSafeIntegerIn(value, 1, MAX_EXP_IN_SECONDS)) {
    return reject(`claims exp_in must be an integer from 1 to ${MAX_EXP_IN_SECONDS}`)
  }
  return value
}

const rejectUnusableExpIn = (set: Record<string, unknown>, expIn: number) => {
  if (Object.hasOwn(set, 'exp')) reject('claims cannot combine exp_in with exp in set')
  const maxIat = Number.MAX_SAFE_INTEGER - expIn
  if (Object.hasOwn(set, 'iat') && !isSafeIntegerIn(set.iat, 0, maxIat)) {
    reject(`claims with exp_in needs iat in set to be an integer from 0 to ${maxIat}`)
  }
}

const rejectUnusableEdits = ({ setNames, remove }: { setNames: string[]; remove: string[] }) => {
  if (setNames.length === 0 && remove.length === 0) {
    reject('claims needs at least one edit in set, remove or exp_in')
  }
  const conflict = setNames.find((name) => remove.includes(name))
  if (conflict !== undefined) reject(`claims cannot set and remove ${conflict}`)
}

const rejectProtected = ({ edited, route }: { edited: string[]; route: string }) => {
  const protectedName = edited.find((name) => PROTECTED_SIGNED_CLAIMS[route]?.includes(name))
  if (protectedName !== undefined) reject(`claim ${protectedName} of a signed token on ${route} cannot be changed`)
}

const parseClaims = (fault: Record<string, unknown>, route: string): CryptoFaultDto => {
  for (const key of Object.keys(fault)) {
    if (!CLAIMS_FIELDS.has(key)) reject(`unknown claims fault field: ${key}`)
  }
  const target = parseTarget(fault.target)
  requireRoute({ label: `claims with target ${target}`, accepted: CLAIMS_ROUTES[target], route })
  const set = parseSet(fault.set)
  const remove = parseRemove(fault.remove)

  const expIn = parseExpIn(fault.exp_in)
  if (expIn !== undefined) rejectUnusableExpIn(set, expIn)

  const setNames = expIn === undefined ? Object.keys(set) : [...Object.keys(set), 'exp']
  rejectUnusableEdits({ setNames, remove })
  if (target === 'signed') rejectProtected({ edited: [...setNames, ...remove], route })
  return { kind: 'claims', target, set, remove, ...(expIn === undefined ? {} : { exp_in: expIn }) }
}

/**
 * @throws CryptoFaultRejected for an unknown field, a bad value, a protected claim or a route the kind cannot fire on.
 */
export const parseCryptoFault = (raw: Record<string, unknown>, route: string): CryptoFaultDto => {
  const { kind } = raw
  if (!isCryptoFaultKind(kind)) return reject(`unknown crypto fault kind: ${String(kind)}`)
  if (kind === 'claims') return parseClaims(raw, route)

  for (const key of Object.keys(raw)) {
    if (key !== 'kind') reject(`unknown ${kind} fault field: ${key}`)
  }
  requireRoute({ label: kind, accepted: KIND_ROUTES[kind], route })
  return { kind }
}
