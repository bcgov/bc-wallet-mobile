import { UnsecuredJWT } from 'jose'

import { AttestationError } from '../errors/attestation.error.js'
import { ATTESTATION_CLOCK_SKEW_SECONDS, readAttestation } from './attestation-claims.js'

const EXP = 1_800_000_000
const VALID = { aud: 'https://ias.example/device/', iss: 'old', sub: 'old', exp: EXP, jti: 'j-1' }
const at = (seconds: number, extraMs = 0) => new Date(seconds * 1000 + extraMs)

const segment = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
// `alg` is the only header field that is read; the signature is never checked, so any text will do.
const signedShape = (claims: Record<string, unknown>, header: unknown = { alg: 'RS512' }): string =>
  `${segment(header)}.${segment(claims)}.c2ln`

const refusal = (attestation: string, now = at(EXP - 30)): number | undefined => {
  try {
    readAttestation(attestation, now)
  } catch (error) {
    if (error instanceof AttestationError) return error.status
    throw error
  }
  return undefined
}

describe('readAttestation', () => {
  it('reads the approver and jti from sub and jti', () => {
    expect(readAttestation(signedShape({ ...VALID, sub: 'approver' }), at(EXP - 30))).toEqual({
      jti: 'j-1',
      approverClientId: 'approver',
      exp: EXP,
    })
  })

  it('accepts an audience array of strings', () => {
    expect(refusal(signedShape({ ...VALID, aud: ['a', 'b'] }))).toBeUndefined()
  })

  it.each([
    ['not a JWT', 'not-a-jwt'],
    ['a malformed protected header', `${'!!'}.${segment(VALID)}.c2ln`],
    ['a header that is not JSON', `${Buffer.from('nope').toString('base64url')}.${segment(VALID)}.c2ln`],
    ['alg none', new UnsecuredJWT(VALID).encode()],
    ['no alg', signedShape(VALID, {})],
    ['an empty alg', signedShape(VALID, { alg: '' })],
    ['a numeric alg', signedShape(VALID, { alg: 1 })],
  ])('refuses %s with 400', (_name, attestation) => {
    expect(refusal(attestation)).toBe(400)
  })

  const without = (claim: string) => {
    const { [claim]: _omitted, ...rest } = VALID as Record<string, unknown>
    return rest
  }

  it.each(['aud', 'sub', 'iss', 'exp', 'jti'])('refuses a missing %s with 400', (claim) => {
    expect(refusal(signedShape(without(claim)))).toBe(400)
  })

  it.each([
    ['an empty jti', { jti: '' }],
    ['a numeric jti', { jti: 7 }],
    ['an empty sub', { sub: '' }],
    ['an empty iss', { iss: '' }],
    ['an empty aud', { aud: '' }],
    ['an empty aud array', { aud: [] }],
    ['an aud array with a number', { aud: ['a', 1] }],
    ['a numeric aud', { aud: 3 }],
    ['a string exp', { exp: String(EXP) }],
    ['a null exp', { exp: null }],
  ])('refuses %s with 400', (_name, claims) => {
    expect(refusal(signedShape({ ...VALID, ...claims }))).toBe(400)
  })

  it('refuses an exp that is not finite', () => {
    // JSON.stringify cannot write one, but the parser reads 1e999 as Infinity.
    const payload = Buffer.from(JSON.stringify(VALID).replace(String(EXP), '1e999')).toString('base64url')
    expect(JSON.parse(Buffer.from(payload, 'base64url').toString()) as { exp: number }).toMatchObject({
      exp: Infinity,
    })
    expect(refusal(`${segment({ alg: 'RS512' })}.${payload}.c2ln`)).toBe(400)
  })

  describe('expiry', () => {
    const grace = ATTESTATION_CLOCK_SKEW_SECONDS
    const attestation = signedShape(VALID)

    it('accepts one millisecond before exp plus the skew, and exactly at it', () => {
      expect(refusal(attestation, at(EXP + grace, -1))).toBeUndefined()
      expect(refusal(attestation, at(EXP + grace))).toBeUndefined()
    })

    it('refuses one millisecond after exp plus the skew', () => {
      expect(refusal(attestation, at(EXP + grace, 1))).toBe(400)
    })

    it('refuses an exp in the distant past', () => {
      expect(refusal(signedShape({ ...VALID, exp: 1 }), at(EXP))).toBe(400)
    })
  })
})
