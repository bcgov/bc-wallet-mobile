import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { type JSONWebKeySet, SignJWT } from 'jose'
import request from 'supertest'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { encryptedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const A = 'client-a'
const SHAGGY = { csn: 'C42606379', birthDate: '1998-11-14' }
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

// A whole second, so the issue second and the expiry offsets below read exactly.
const T = new Date('2031-03-04T05:06:07.000Z')
const at = (offsetMs: number) => new Date(T.getTime() + offsetMs)

type Discovery = {
  issuer: string
  jwks_uri: string
  token_endpoint: string
  device_authorization_endpoint: string
}
type TokenBody = { id_token: string; refresh_token: string }

describe('token device count at the issue second (e2e)', () => {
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
    app.get(ClientStore).save({
      clientId: A,
      registrationAccessToken: `rat-${A}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'device-key-a')] },
      createdAt: new Date('2020-01-02T03:04:05.000Z'),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const clientAssertion = () =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS512' })
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .setIssuer(A)
      .setSubject(A)
      .sign(privateKey)

  const post = async (grant: [string, string][]) => {
    const pairs: [string, string][] = [
      ...grant,
      ['client_id', A],
      ['client_assertion_type', ASSERTION_TYPE],
      ['client_assertion', await clientAssertion()],
    ]
    const res = await request(server)
      .post(new URL(discovery.token_endpoint).pathname)
      .type('form')
      .send(pairs.map(([key, value]) => `${key}=${value}`).join('&'))
      .expect(200)
    return res.body as TokenBody
  }

  const idTokenOf = ({ id_token: idToken }: TokenBody) => encryptedClaims(idToken, privateKey, published)

  const approvedDeviceCode = async () => {
    const res = await request(server)
      .post(new URL(discovery.device_authorization_endpoint).pathname)
      .type('form')
      .send({ client_id: A, card_serial_number: SHAGGY.csn, birth_date: SHAGGY.birthDate })
      .expect(200)
    const { device_code: deviceCode } = res.body as { device_code: string }
    const store = app.get(DeviceCodeStore)
    store.save({ ...(store.get(deviceCode) as DeviceCodeRecord), status: DeviceCodeStatus.Approved })
    return deviceCode
  }

  it('counts a device whose expiry falls after the issue second, and drops it once that second passes it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T)
    const deviceCode = await approvedDeviceCode()
    const clients = app.get(ClientStore)
    clients.save({
      ...(clients.get(A) as ClientRegistration),
      mobileApp: { status: MobileAppStatus.Activated, expiresAt: at(500) },
    })

    vi.setSystemTime(at(900))
    const issued = await post([
      ['grant_type', DEVICE_CODE_GRANT],
      ['device_code', deviceCode],
    ])
    const issuedClaims = await idTokenOf(issued)
    expect(issuedClaims.iat).toBe(T.getTime() / 1000)
    expect(issuedClaims.bcsc_devices_count).toBe(1)

    vi.setSystemTime(at(1000))
    const refreshed = await post([
      ['grant_type', 'refresh_token'],
      ['refresh_token', issued.refresh_token],
    ])
    const refreshedClaims = await idTokenOf(refreshed)
    expect(refreshedClaims.iat).toBe(T.getTime() / 1000 + 1)
    expect(refreshedClaims.bcsc_devices_count).toBe(0)
  })
})
