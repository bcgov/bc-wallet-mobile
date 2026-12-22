import { IasRoute } from '../../../common/route-name/route-name.decorator.js'
import type { CryptoFaultDto } from '../dto/crypto-fault.dto.js'
import { CRYPTO_FAULT_KINDS, CryptoFaultRejected, isCryptoFaultKind, parseCryptoFault } from './crypto-fault.parser.js'

const { Token, Userinfo, Register, RegisterRead, RegisterUpdate, Jwks } = IasRoute
const ROUTES: string[] = [...Object.values(IasRoute), 'cardtap_status']
const TOKEN_OR_USERINFO = [Token, Userinfo]
const SHARED_KINDS = ['jwe_bad_tag', 'jwe_bad_ciphertext', 'jwe_wrong_key', 'jwe_wrong_kid', 'jwe_plain_jws']

const ACCEPTED: Record<string, string[]> = {
  ...Object.fromEntries([...SHARED_KINDS, 'jws_wrong_key', 'jws_alg_none'].map((kind) => [kind, TOKEN_OR_USERINFO])),
  jwe_unsigned_claims: [Token],
  'claims (encrypted)': TOKEN_OR_USERINFO,
  'claims (signed)': [Token, Register, RegisterUpdate],
  jwks_other_key: [Jwks],
  registration_other_modulus: [Register, RegisterRead, RegisterUpdate],
}

const faultFor = (name: string): Record<string, unknown> => {
  const claims = /^claims \((\w+)\)$/.exec(name)?.[1]
  return claims === undefined ? { kind: name } : { kind: 'claims', target: claims, set: { iss: 'x' } }
}

const rejection = (raw: Record<string, unknown>, route: string): string => {
  try {
    parseCryptoFault(raw, route)
  } catch (error) {
    expect(error).toBeInstanceOf(CryptoFaultRejected)
    return (error as Error).message
  }
  return expect.unreachable()
}

describe('parseCryptoFault', () => {
  describe('routes', () => {
    it.each(Object.entries(ACCEPTED))('accepts %s on exactly its routes and names them otherwise', (name, accepted) => {
      for (const route of ROUTES) {
        if (accepted.includes(route)) {
          expect(parseCryptoFault(faultFor(name), route).kind).toBe(faultFor(name).kind)
        } else {
          const message = rejection(faultFor(name), route)
          expect(message).toContain(`not for route ${route}`)
          expect(/\(routes: ([^)]*)\)$/.exec(message)?.[1]?.split(', ')).toEqual(accepted)
        }
      }
    })

    it('knows every kind the table covers', () => {
      const covered = Object.keys(ACCEPTED).map((name) => faultFor(name).kind)
      expect([...new Set(covered)].sort()).toEqual([...CRYPTO_FAULT_KINDS].sort())
    })

    it.each(['drop', 'date_skew', 'constructor', 5, undefined])('does not take %s for a crypto kind', (kind) => {
      expect(isCryptoFaultKind(kind)).toBe(false)
    })
  })

  describe('kinds that take nothing', () => {
    it('refuses a field', () => {
      expect(rejection({ kind: 'jwe_bad_tag', ms: 5 }, Token)).toBe('unknown jwe_bad_tag fault field: ms')
    })

    it('returns only the kind', () => {
      expect(parseCryptoFault({ kind: 'jwks_other_key' }, Jwks)).toStrictEqual({ kind: 'jwks_other_key' })
    })
  })

  describe('claims', () => {
    const claims = (extra: Record<string, unknown>) => ({ kind: 'claims', ...extra })

    it('defaults the target to encrypted and fills set and remove', () => {
      expect(parseCryptoFault(claims({ set: { exp: 1 } }), Token)).toStrictEqual({
        kind: 'claims',
        target: 'encrypted',
        set: { exp: 1 },
        remove: [],
      })
    })

    it('sends any JSON value as given', () => {
      const set = { aud: ['a', 'b'], nested: { n: null }, 'dotted.name': 1 }

      expect((parseCryptoFault(claims({ set }), Token) as Extract<CryptoFaultDto, { kind: 'claims' }>).set).toEqual(set)
    })

    it.each([
      ['an unknown field', { set: { a: 1 }, extra: 1 }, 'unknown claims fault field: extra'],
      ['a bad target', { target: 'refresh', set: { a: 1 } }, 'claims target must be "encrypted" or "signed"'],
      ['a set that is an array', { set: [] }, 'claims set must be an object'],
      ['a set that is null', { set: null }, 'claims set must be an object'],
      ['an empty set name', { set: { '': 1 } }, 'claims set names must be non-empty'],
      ['a remove that is not an array', { remove: 'exp' }, 'claims remove must be an array of non-empty strings'],
      ['a remove with an empty name', { remove: [''] }, 'claims remove must be an array of non-empty strings'],
      ['a remove with a number', { remove: [1] }, 'claims remove must be an array of non-empty strings'],
      ['no set and no remove', {}, 'claims needs at least one edit in set, remove or exp_in'],
      [
        'an empty set and an empty remove',
        { set: {}, remove: [] },
        'claims needs at least one edit in set, remove or exp_in',
      ],
      ['the same name in set and remove', { set: { exp: 1 }, remove: ['exp'] }, 'claims cannot set and remove exp'],
    ])('refuses %s', (_name, extra, message) => {
      expect(rejection(claims(extra), Token)).toBe(message)
    })

    it('accepts a name repeated inside remove', () => {
      expect(parseCryptoFault(claims({ remove: ['exp', 'exp'] }), Token)).toMatchObject({ remove: ['exp', 'exp'] })
    })

    it.each([Token, Register, RegisterUpdate])('protects jti of a signed token on %s', (route) => {
      expect(rejection(claims({ target: 'signed', set: { jti: 'x' } }), route)).toContain('jti')
      expect(rejection(claims({ target: 'signed', remove: ['jti'] }), route)).toContain('jti')
    })

    it.each(['azp', 'client_id'])('protects %s of the access token', (name) => {
      expect(rejection(claims({ target: 'signed', set: { [name]: 'x' } }), Token)).toContain(name)
      expect(rejection(claims({ target: 'signed', remove: [name] }), Token)).toContain(name)
    })

    it.each([Register, RegisterUpdate])('protects aud, azp and client_id of the registration token on %s', (route) => {
      for (const name of ['aud', 'azp', 'client_id']) {
        expect(rejection(claims({ target: 'signed', set: { [name]: 'x' } }), route)).toContain(name)
        expect(rejection(claims({ target: 'signed', remove: [name] }), route)).toContain(name)
      }
    })

    it.each([Register, RegisterUpdate])('accepts other claims of the registration token on %s', (route) => {
      expect(parseCryptoFault(claims({ target: 'signed', set: { iss: 'x' }, remove: ['iat'] }), route)).toMatchObject({
        set: { iss: 'x' },
        remove: ['iat'],
      })
    })

    it('does not protect aud on the encrypted target', () => {
      expect(parseCryptoFault(claims({ set: { aud: 'x' } }), Token)).toMatchObject({ set: { aud: 'x' } })
    })

    it.each([Token, Userinfo])('accepts jti on the encrypted target of %s', (route) => {
      expect(parseCryptoFault(claims({ set: { jti: 'x' } }), route)).toMatchObject({ set: { jti: 'x' } })
    })

    describe('exp_in', () => {
      const EXP_IN_MESSAGE = 'claims exp_in must be an integer from 1 to 315360000'
      const maxIat = (expIn: number) => Number.MAX_SAFE_INTEGER - expIn

      it('is accepted alone and returned', () => {
        expect(parseCryptoFault(claims({ target: 'signed', exp_in: 120 }), Token)).toStrictEqual({
          kind: 'claims',
          target: 'signed',
          set: {},
          remove: [],
          exp_in: 120,
        })
      })

      it.each([
        ['encrypted', Token],
        ['encrypted', Userinfo],
        ['signed', Token],
        ['signed', Register],
        ['signed', RegisterUpdate],
      ])('is accepted on the %s target of %s', (target, route) => {
        expect(parseCryptoFault(claims({ target, exp_in: 120 }), route)).toMatchObject({ exp_in: 120 })
      })

      it('is still refused on a route the target does not take', () => {
        expect(rejection(claims({ target: 'signed', exp_in: 120 }), Userinfo)).toContain('is not for route userinfo')
      })

      it.each([1, 315_360_000])('accepts %s', (expIn) => {
        expect(parseCryptoFault(claims({ exp_in: expIn }), Token)).toMatchObject({ exp_in: expIn })
      })

      it.each([0, 315_360_001, -1, 1.5, '120', null, true])('refuses %j', (expIn) => {
        expect(rejection(claims({ exp_in: expIn }), Token)).toBe(EXP_IN_MESSAGE)
      })

      it('refuses exp in set', () => {
        expect(rejection(claims({ set: { exp: 1 }, exp_in: 120 }), Token)).toBe(
          'claims cannot combine exp_in with exp in set'
        )
      })

      it('refuses exp in remove', () => {
        expect(rejection(claims({ exp_in: 120, remove: ['exp'] }), Token)).toBe('claims cannot set and remove exp')
      })

      it.each([0, 1_800_000_000, maxIat(120)])('accepts iat %s in set', (iat) => {
        expect(parseCryptoFault(claims({ set: { iat }, exp_in: 120 }), Token)).toMatchObject({ set: { iat } })
      })

      it.each([maxIat(120) + 1, -1, 1.5, 'soon', null])('refuses iat %j in set', (iat) => {
        expect(rejection(claims({ set: { iat }, exp_in: 120 }), Token)).toBe(
          `claims with exp_in needs iat in set to be an integer from 0 to ${maxIat(120)}`
        )
      })

      it('leaves iat in set free without exp_in', () => {
        expect(parseCryptoFault(claims({ set: { iat: 'soon' } }), Token)).toMatchObject({ set: { iat: 'soon' } })
      })

      it('is accepted with remove iat', () => {
        expect(parseCryptoFault(claims({ exp_in: 120, remove: ['iat'] }), Token)).toMatchObject({
          remove: ['iat'],
          exp_in: 120,
        })
      })

      it('is accepted with other edits', () => {
        expect(parseCryptoFault(claims({ set: { iss: 'x' }, remove: ['aud'], exp_in: 120 }), Token)).toStrictEqual({
          kind: 'claims',
          target: 'encrypted',
          set: { iss: 'x' },
          remove: ['aud'],
          exp_in: 120,
        })
      })
    })
  })

  it('refuses an unknown kind', () => {
    expect(rejection({ kind: 'melt' }, Token)).toBe('unknown crypto fault kind: melt')
  })
})
