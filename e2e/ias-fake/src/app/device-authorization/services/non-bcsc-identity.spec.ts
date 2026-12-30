import { createPrivateKey } from 'node:crypto'

import { SignJWT, UnsecuredJWT } from 'jose'

import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from '../../../../test/crypto/device-keys.js'
import { CardType } from '../../../common/store/identity.store.js'
import { nonBcscIdentity } from './non-bcsc-identity.js'

const CLAIMS = {
  iss: 'client-a',
  sub: 'client-a',
  aud: 'http://localhost:3000/device/',
  family_name: 'Jones',
  given_name: 'Fred',
  middle_name: 'Herman',
  birthdate: '1968-09-18',
  address: {
    street_address: '2 Mystery Lane',
    postal_code: 'V8W 0A0',
    locality: 'Victoria',
    region: 'BC',
    country: 'CA',
  },
  gender: 'unknown',
}

const sign = (claims: Record<string, unknown>, key = DEVICE_KEY_A) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS512', kid: androidShapedJwk(key, 'k').kid })
    .sign(createPrivateKey({ key, format: 'jwk' }))

const without = (claim: string) => Object.fromEntries(Object.entries(CLAIMS).filter(([key]) => key !== claim))

describe('nonBcscIdentity', () => {
  it('maps the claims onto a NA identity with no card serial number', async () => {
    expect(nonBcscIdentity(await sign(CLAIMS), 'id-1')).toEqual({
      id: 'id-1',
      cardType: CardType.NA,
      birthdate: '1968-09-18',
      givenName: 'Fred',
      familyName: 'Jones',
      middleNames: 'Herman',
      gender: 'U',
      address: {
        streetAddress: '2 Mystery Lane',
        locality: 'Victoria',
        region: 'BC',
        postalCode: 'V8W 0A0',
        country: 'CA',
      },
    })
  })

  it('stores a mononym with no given name, and a hint with no middle name, as the app omits them', async () => {
    const identity = nonBcscIdentity(await sign(without('given_name')), 'id-1')
    expect(identity?.givenName).toBe('')
    const noMiddle = nonBcscIdentity(await sign(without('middle_name')), 'id-1')
    expect(noMiddle).not.toHaveProperty('middleNames')
  })

  it.each([
    ['male', 'M'],
    ['female', 'F'],
    ['unknown', 'U'],
  ])('maps gender %s to %s', async (word, code) => {
    expect(nonBcscIdentity(await sign({ ...CLAIMS, gender: word }), 'id-1')?.gender).toBe(code)
  })

  it.each(['diverse', 'constructor', 7, null])('leaves out gender %j', async (gender) => {
    expect(nonBcscIdentity(await sign({ ...CLAIMS, gender }), 'id-1')).not.toHaveProperty('gender')
  })

  it.each([
    ['an empty middle name', { middle_name: '' }],
    ['a middle name that is not a string', { middle_name: 4 }],
  ])('stores no middle name for %s', async (_name, claims) => {
    expect(nonBcscIdentity(await sign({ ...CLAIMS, ...claims }), 'id-1')).not.toHaveProperty('middleNames')
  })

  it.each([
    ['no address', without('address')],
    ['an address that is a string', { ...CLAIMS, address: 'home' }],
    ['a null address', { ...CLAIMS, address: null }],
    ['address members that are not strings', { ...CLAIMS, address: { street_address: 4, locality: {}, region: [] } }],
  ])('stores an empty address for %s', async (_name, claims) => {
    const identity = nonBcscIdentity(await sign(claims), 'id-1')
    expect(identity?.address).toEqual({ streetAddress: '', locality: '', region: '', postalCode: '', country: '' })
  })

  it('stores a name that is not a string as empty', async () => {
    const identity = nonBcscIdentity(await sign({ ...CLAIMS, family_name: 4, given_name: ['Fred'] }), 'id-1')
    expect(identity).toMatchObject({ familyName: '', givenName: '' })
  })

  describe('a hint that is never verified', () => {
    it.each([
      ['an unsigned one', () => new UnsecuredJWT(CLAIMS).encode()],
      ['one signed by another key', () => sign(CLAIMS, DEVICE_KEY_B)],
      ['an expired one', () => sign({ ...CLAIMS, iat: 1, exp: 2 })],
      ['one with another issuer and audience', () => sign({ ...CLAIMS, iss: 'someone', aud: 'elsewhere' })],
    ])('decodes %s', async (_name, make) => {
      expect(nonBcscIdentity(await make(), 'id-1')).toMatchObject({ familyName: 'Jones', birthdate: '1968-09-18' })
    })
  })

  describe('a hint it refuses', () => {
    it.each([
      ['a five-part JWE', 'a.b.c.d.e'],
      ['text that is not a JWT', 'x.y.z'],
      ['an empty string', ''],
      ['a payload that is not a JSON object', `${btoa('{"alg":"none"}')}.${btoa('"text"')}.`],
    ])('returns undefined for %s', (_name, hint) => {
      expect(nonBcscIdentity(hint, 'id-1')).toBeUndefined()
    })

    // decodeProtectedHeader rejects an empty segment and non-object JSON, and accepts `{}` and `{"alg":"none"}`.
    it.each([
      ['an empty header segment', ''],
      ['a header that is not JSON', btoa('not json')],
      ['a header that is a JSON array', btoa('[]')],
      ['a header that is a JSON string', btoa('"text"')],
    ])('returns undefined for %s with a valid payload', (_name, header) => {
      const payload = btoa(JSON.stringify(CLAIMS))
      expect(nonBcscIdentity(`${header}.${payload}.`, 'id-1')).toBeUndefined()
    })

    it.each([
      ['an empty JSON object header', 'e30'],
      ['an alg none header', btoa('{"alg":"none"}')],
    ])('still decodes %s', (_name, header) => {
      const payload = btoa(JSON.stringify(CLAIMS))
      expect(nonBcscIdentity(`${header}.${payload}.`, 'id-1')).toMatchObject({ familyName: 'Jones' })
    })

    it.each([
      ['an impossible date', '1968-02-30'],
      ['a compact date', '19680918'],
      ['an empty date', ''],
      ['a date that is not a string', 19680918],
      ['no date', undefined],
    ])('returns undefined for a birthdate that is %s', async (_name, birthdate) => {
      expect(nonBcscIdentity(await sign({ ...CLAIMS, birthdate }), 'id-1')).toBeUndefined()
    })
  })
})
