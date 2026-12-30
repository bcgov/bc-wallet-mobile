import { createPrivateKey, type KeyObject, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { type JSONWebKeySet, SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { violations } from './drift/schemas.js'
import { encryptedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const SHAGGY = { csn: 'C42606379', birthDate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthDate: '1995-12-17' }
const MAXIMUM = 2_147_483_647

type Persona = typeof SHAGGY
type Device = { id: string; jwk: typeof DEVICE_KEY_A; key: KeyObject }
const device = (id: string, jwk: typeof DEVICE_KEY_A): Device => ({
  id,
  jwk,
  key: createPrivateKey({ key: jwk, format: 'jwk' }),
})
const A = device('client-a', DEVICE_KEY_A)
const B = device('client-b', DEVICE_KEY_B)
const C = device('client-c', DEVICE_KEY_A)

type Discovery = {
  issuer: string
  jwks_uri: string
  token_endpoint: string
  device_authorization_endpoint: string
}
type TokenBody = { id_token: string; refresh_token: string }

describe('the device limit (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let published: JSONWebKeySet

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    published = (await request(server).get(new URL(discovery.jwks_uri).pathname)).body as JSONWebKeySet
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    for (const { id, jwk } of [A, B, C]) {
      app.get(ClientStore).save({
        clientId: id,
        registrationAccessToken: `rat-${id}`,
        metadata: {},
        jwks: { keys: [androidShapedJwk(jwk, `device-key-${id}`)] },
        createdAt: new Date('2020-01-02T03:04:05.000Z'),
      })
    }
  })

  const clientAssertion = ({ id, key }: Device) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS512' })
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .setIssuer(id)
      .setSubject(id)
      .sign(key)

  const post = async (from: Device, grant: [string, string][]) => {
    const pairs: [string, string][] = [
      ...grant,
      ['client_id', from.id],
      ['client_assertion_type', ASSERTION_TYPE],
      ['client_assertion', await clientAssertion(from)],
    ]
    const res = await request(server)
      .post(new URL(discovery.token_endpoint).pathname)
      .type('form')
      .send(pairs.map(([key, value]) => `${key}=${value}`).join('&'))
      .expect(200)
    return res.body as TokenBody
  }

  // The count includes an approved device before its token exchange, so approve only the devices a test needs.
  const approvedDeviceCode = async ({ id }: Device, persona: Persona) => {
    const res = await request(server)
      .post(new URL(discovery.device_authorization_endpoint).pathname)
      .type('form')
      .send({ client_id: id, card_serial_number: persona.csn, birth_date: persona.birthDate })
      .expect(200)
    const { device_code: deviceCode } = res.body as { device_code: string }
    const store = app.get(DeviceCodeStore)
    store.save({ ...(store.get(deviceCode) as DeviceCodeRecord), status: DeviceCodeStatus.Approved })
    return deviceCode
  }

  const exchange = (from: Device, deviceCode: string) =>
    post(from, [
      ['grant_type', DEVICE_CODE_GRANT],
      ['device_code', deviceCode],
    ])
  const enrol = async (from: Device, persona: Persona = SHAGGY) =>
    exchange(from, await approvedDeviceCode(from, persona))
  const refresh = (from: Device, { refresh_token: token }: TokenBody) =>
    post(from, [
      ['grant_type', 'refresh_token'],
      ['refresh_token', token],
    ])
  const claimsOf = async ({ key }: Device, { id_token: idToken }: TokenBody) => {
    const claims = await encryptedClaims(idToken, key, published)
    expect(violations('IdToken', claims)).toEqual([])
    return claims
  }

  const view = async () => (await request(server).get('/__fake/device-limit').expect(200)).body as unknown
  const put = (body: object) => request(server).put('/__fake/device-limit').send(body)
  const set = async (limit: number) => (await put({ max_devices: limit }).expect(200)).body as unknown
  const restore = (query = '') => request(server).delete(`/__fake/device-limit${query}`)

  it('reports 5 when nothing is set', async () => {
    expect(await view()).toEqual({ max_devices: 5 })
  })

  it('puts the set limit on the id_token of the exchange and of a refresh, beside the real count', async () => {
    expect(await set(1)).toEqual({ max_devices: 1 })
    expect(await view()).toEqual({ max_devices: 1 })

    const issued = await enrol(A)
    expect(await claimsOf(A, issued)).toMatchObject({ bcsc_max_devices: 1, bcsc_devices_count: 1 })
    expect(await claimsOf(A, await refresh(A, issued))).toMatchObject({ bcsc_max_devices: 1 })
  })

  it('gives a refresh the limit set since the exchange', async () => {
    const issued = await enrol(A)
    expect(await claimsOf(A, issued)).toMatchObject({ bcsc_max_devices: 5 })

    await set(3)
    expect(await claimsOf(A, await refresh(A, issued))).toMatchObject({ bcsc_max_devices: 3 })
  })

  it('gives different people the same limit, each with their own count', async () => {
    await set(4)
    const shaggys = await approvedDeviceCode(A, SHAGGY)
    const velmas = await approvedDeviceCode(B, VELMA)
    await approvedDeviceCode(C, VELMA)

    expect(await claimsOf(A, await exchange(A, shaggys))).toMatchObject({ bcsc_max_devices: 4, bcsc_devices_count: 1 })
    expect(await claimsOf(B, await exchange(B, velmas))).toMatchObject({ bcsc_max_devices: 4, bcsc_devices_count: 2 })
  })

  it('accepts the largest value and carries it in the id_token', async () => {
    expect(await set(MAXIMUM)).toEqual({ max_devices: MAXIMUM })
    expect(await view()).toEqual({ max_devices: MAXIMUM })
    expect(await claimsOf(A, await enrol(A))).toMatchObject({ bcsc_max_devices: MAXIMUM })
  })

  it('neither caps nor overwrites a count above the limit', async () => {
    await set(1)
    await approvedDeviceCode(B, SHAGGY)
    expect(await claimsOf(A, await enrol(A))).toMatchObject({ bcsc_devices_count: 2, bcsc_max_devices: 1 })
  })

  it('restores 5 on DELETE, and the next refresh carries it', async () => {
    await set(1)
    const issued = await enrol(A)

    const res = await restore().expect(204)
    expect(res.text).toBe('')
    expect(await view()).toEqual({ max_devices: 5 })
    expect(await claimsOf(A, await refresh(A, issued))).toMatchObject({ bcsc_max_devices: 5 })
  })

  it('keeps the limit through a reset of one client, and restores it on a full reset', async () => {
    await set(2)
    await request(server).post(`/__fake/reset?client_id=${A.id}`).expect(204)
    expect(app.get(ClientStore).get(A.id)).toBeUndefined()
    expect(await view()).toEqual({ max_devices: 2 })

    await request(server).post('/__fake/reset').expect(204)
    expect(await view()).toEqual({ max_devices: 5 })
  })

  const raw = (body: string) => request(server).put('/__fake/device-limit').type('json').send(body)

  it.each<[string, () => request.Test]>([
    ['zero', () => put({ max_devices: 0 })],
    ['a negative number', () => put({ max_devices: -1 })],
    ['a fraction', () => put({ max_devices: 1.5 })],
    ['a string', () => put({ max_devices: '3' })],
    ['null', () => put({ max_devices: null })],
    ['a boolean', () => put({ max_devices: true })],
    ['one past the maximum', () => put({ max_devices: MAXIMUM + 1 })],
    ['an empty object', () => put({})],
    ['an unknown key beside a valid value', () => put({ max_devices: 3, client_id: 'client-a' })],
    ['a wrong key', () => put({ limit: 3 })],
    ['an array body', () => put([3])],
    ['no body', () => request(server).put('/__fake/device-limit')],
    ['a form post', () => request(server).put('/__fake/device-limit').type('form').send('max_devices=3')],
    ['a query string on PUT', () => put({ max_devices: 3 }).query({ client_id: 'client-a' })],
    ['a DELETE with a query string', () => restore('?client_id=client-a')],
    ['a DELETE with a body', () => restore().send({})],
  ])('answers 400 and changes nothing for %s', async (_name, call) => {
    await set(2)
    const res = await call().expect(400)
    expect(res.body).toEqual({ error: 'invalid_request', error_description: expect.any(String) as string })
    expect(await view()).toEqual({ max_devices: 2 })
  })

  // The framework's parser answers these before the handler, so the body is not the fake's to assert.
  it.each(['3', '{"max_devices":'])('answers 400 and changes nothing for the raw body %s', async (body) => {
    await set(2)
    await raw(body).expect(400)
    expect(await view()).toEqual({ max_devices: 2 })
  })

  it('is not recorded in the request log', async () => {
    await set(2)
    const res = await request(server).get('/__fake/requests?unattributed=true').expect(200)
    expect(res.body).toEqual({ requests: [] })
  })
})
