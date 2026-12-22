import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import type { JSONWebKeySet } from 'jose'
import { SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { IdentityStore } from '../src/common/store/identity.store.js'
import { StoreResetService } from '../src/common/store/store-reset.service.js'
import { AppConfig } from '../src/config/app-config.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { violations } from './drift/schemas.js'
import { encryptedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'
import { spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const NON_BCSC_PROCESS = 'IDIM L3 Remote Non-BCSC Identity Verification'
const devicePrivateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

// The claims useAuthorizationApi.tsx authorizeDeviceWithUnknownBCSC signs for Fred; iss, sub and aud are added per call.
const FRED_CLAIMS = {
  family_name: 'Jones',
  given_name: 'Fred',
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

// The app's ServicePeriod and ServiceHours (useVideoCallApi.tsx); the unavailable-period entries are never sent.
interface ServiceHours {
  time_zone: string
  regular_service_periods: { start_day: string; end_day: string; start_time: string; end_time: string }[]
  service_unavailable_periods: never[]
}

// The fields of useAuthorizationApi.tsx DeviceAuthorizationResponse the app reads, plus the two video-call fields it declares.
type AppResponse = {
  device_code: string
  user_code: string
  expires_in: number
  verification_options: string
  process: string
  verified_email?: string
  evidence_upload_uri: string
  video_service_hours?: ServiceHours
}

const SIT_VIDEO_SERVICE_HOURS: ServiceHours = {
  time_zone: 'America/Vancouver',
  regular_service_periods: [
    { start_day: 'MONDAY', end_day: 'MONDAY', start_time: '07:30', end_time: '17:00' },
    { start_day: 'TUESDAY', end_day: 'TUESDAY', start_time: '07:30', end_time: '17:00' },
    { start_day: 'WEDNESDAY', end_day: 'WEDNESDAY', start_time: '07:30', end_time: '17:00' },
    { start_day: 'THURSDAY', end_day: 'THURSDAY', start_time: '07:30', end_time: '17:00' },
    { start_day: 'FRIDAY', end_day: 'FRIDAY', start_time: '07:30', end_time: '17:00' },
  ],
  service_unavailable_periods: [],
}

type ErrorBody = { error: string; error_description: string }

// TestUsers in bc-wallet-mobile e2e/src/constants.ts, dob as the app sends it (YYYY-MM-DD).
const CARD_PERSONAS = [
  { id: 'shaggy', csn: 'C42606379', dob: '1998-11-14', name: 'Shaggy Rogers', cardType: 'STANDALONE' },
  { id: 'velma', csn: 'C82643367', dob: '1995-12-17', name: 'Velma Dinkley', cardType: 'COMBO' },
  { id: 'daphne', csn: 'C26444539', dob: '1980-09-22', name: 'Daphne Blake', cardType: 'NONPHOTO' },
  { id: 'scrappy', csn: 'C30397560', dob: '2020-01-01', name: 'Scrappy Doo', cardType: 'STANDALONE' },
]

// Pinned so a developer's PUBLIC_BASE_URL cannot change the URLs these specs assert.
const appWithEnv = (env: NodeJS.ProcessEnv) =>
  createTestApp({ customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv(env)) })

describe('device authorization (e2e)', () => {
  let app: NestExpressApplication
  let overrideApp: NestExpressApplication

  beforeAll(async () => {
    app = await appWithEnv({})
    overrideApp = await appWithEnv({ PUBLIC_BASE_URL: 'https://ias.example.test/' })
  })

  beforeEach(() => {
    app.get(StoreResetService).resetAll()
  })

  afterAll(async () => {
    await app.close()
    await overrideApp.close()
  })

  const endpointPath = async (target = app, host?: string): Promise<string> => {
    const res = await request(target.getHttpServer())
      .get(DISCOVERY)
      .set(host ? { Host: host } : {})
    const body = res.body as { device_authorization_endpoint: string }
    return new URL(body.device_authorization_endpoint).pathname
  }

  const lookup = async (fields: Record<string, string>, host?: string, target = app) => {
    const req = request(target.getHttpServer())
      .post(await endpointPath(target, host))
      .set(host ? { Host: host } : {})
      .type('form')
    return req.send({ response_type: 'device_code', client_id: 'client-a', scope: 'openid', ...fields })
  }

  const discoveredEvidenceEndpoint = async (host: string, target = app): Promise<string> => {
    const res = await request(target.getHttpServer()).get(DISCOVERY).set('Host', host)
    return (res.body as { evidence_endpoint: string }).evidence_endpoint
  }

  it('answers a CSN and birthdate match with the fields the app reads', async () => {
    const res = await lookup({ card_serial_number: 'C42606379', birth_date: '1998-11-14' })
    const body = res.body as AppResponse
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/application\/json/)
    const date = res.headers.date
    expect(new Date(date).toUTCString()).toBe(date)
    expect(Math.abs(Date.now() - new Date(date).getTime())).toBeLessThan(5000)
    expect(body.device_code).toEqual(expect.any(String))
    expect(body.user_code).toMatch(/^[A-Z]{8}$/)
    expect(body.expires_in).toEqual(expect.any(Number))
    expect(body.verification_options).toBe('video_call back_check counter')
    expect(body.process).toBe('IDIM L3 Remote BCSC Photo Identity Verification')
  })

  describe('video-call fields', () => {
    const ANDROID_HOST = '10.0.2.2:3000'

    it('sends the evidence URI and the service hours when video_call is offered', async () => {
      const res = await lookup({ card_serial_number: 'C42606379', birth_date: '1998-11-14' }, ANDROID_HOST)
      const body = res.body as AppResponse
      expect(res.status).toBe(200)
      expect(body.verification_options).toContain('video_call')
      expect(body.evidence_upload_uri).toBe('http://10.0.2.2:3000/evidence')
      expect(body.evidence_upload_uri).toBe(await discoveredEvidenceEndpoint(ANDROID_HOST))
      expect(body.video_service_hours).toEqual(SIT_VIDEO_SERVICE_HOURS)
      expect(body).not.toHaveProperty('verification_uri_video')
    })

    it.each([
      ['Velma (back_check counter)', 'C82643367', '1995-12-17'],
      ['Scrappy (counter)', 'C30397560', '2020-01-01'],
    ])('sends the evidence URI but no service hours for %s', async (_name, csn, dob) => {
      const res = await lookup({ card_serial_number: csn, birth_date: dob }, ANDROID_HOST)
      const body = res.body as AppResponse
      expect(res.status).toBe(200)
      expect(body.evidence_upload_uri).toBe('http://10.0.2.2:3000/evidence')
      expect(body).not.toHaveProperty('video_service_hours')
      expect(body).not.toHaveProperty('verification_uri_video')
    })

    it('uses PUBLIC_BASE_URL over the request host, as discovery does', async () => {
      const res = await lookup({ card_serial_number: 'C42606379', birth_date: '1998-11-14' }, ANDROID_HOST, overrideApp)
      const body = res.body as AppResponse
      expect(body.evidence_upload_uri).toBe('https://ias.example.test/evidence')
      expect(body.evidence_upload_uri).toBe(await discoveredEvidenceEndpoint(ANDROID_HOST, overrideApp))
    })
  })

  it('answers no match with an error and error_description', async () => {
    const res = await lookup({ card_serial_number: 'C00000000', birth_date: '1998-11-14' })
    expect(res.status).toBe(400)
    expect(res.body as ErrorBody).toEqual({ error: 'invalid_request', error_description: 'card_not_found' })
  })

  it('answers a birthdate in the wrong format with invalid_parameter', async () => {
    const res = await lookup({ card_serial_number: 'C42606379', birth_date: '19981114' })
    expect(res.status).toBe(400)
    expect(res.body as ErrorBody).toEqual({ error: 'invalid_request', error_description: 'invalid_parameter' })
  })

  it('seeds exactly the five personas, and the four with a card authorize', async () => {
    const seeded = app.get(IdentityStore).list()
    expect(seeded.map((identity) => identity.id)).toEqual(['shaggy', 'velma', 'daphne', 'fred', 'scrappy'])
    expect(seeded.find((identity) => identity.id === 'fred')).toMatchObject({
      givenName: 'Fred',
      familyName: 'Jones',
      cardType: 'NA',
      birthdate: '1968-09-18',
    })
    expect(seeded.find((identity) => identity.id === 'fred')?.csn).toBeUndefined()
    expect(seeded.find((identity) => identity.id === 'scrappy')?.verificationOptions).toBe('counter')
    for (const persona of CARD_PERSONAS) {
      expect(seeded.find((identity) => identity.id === persona.id)).toMatchObject({
        givenName: persona.name.split(' ')[0],
        familyName: persona.name.split(' ')[1],
        cardType: persona.cardType,
        csn: persona.csn,
        birthdate: persona.dob,
      })
      const res = await lookup({ card_serial_number: persona.csn, birth_date: persona.dob })
      expect(res.status, persona.id).toBe(200)
      expect(app.get(DeviceCodeStore).getByUserCode((res.body as AppResponse).user_code)?.identityId).toBe(persona.id)
    }
  })

  it('masks the verified email of an identity added through the store', async () => {
    const identities = app.get(IdentityStore)
    const shaggy = identities.get('shaggy')!
    identities.save({
      ...shaggy,
      id: 'emailed',
      csn: 'C99999999',
      verifiedEmail: 'scooby.doo@example.test',
    })
    const res = await lookup({ card_serial_number: 'C99999999', birth_date: shaggy.birthdate })
    expect((res.body as AppResponse).verified_email).toBe('s********o@example.test')
  })

  it('answers the transfer form with the four fields registerDevice reads', async () => {
    const res = await lookup({})
    expect(res.status).toBe(200)
    const body = res.body as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['device_code', 'expires_in', 'user_code', 'verification_options'])
    expect(typeof body.device_code).toBe('string')
    expect(body.user_code).toMatch(/^[A-HJ-NP-Z]{8}$/)
    expect(body).toMatchObject({ expires_in: 604800, verification_options: 'self' })
  })

  describe('without a BC Services Card: id_token_hint', () => {
    type Discovery = { issuer: string; jwks_uri: string; token_endpoint: string; userinfo_endpoint: string }
    const INVALID = { error: 'invalid_request', error_description: 'invalid_parameter' }
    const EMULATOR_HOST = '10.0.2.2:3000'

    const discovery = async () => (await request(app.getHttpServer()).get(DISCOVERY)).body as Discovery

    const hintFor = async (clientId: string, claims: Record<string, unknown> = FRED_CLAIMS) => {
      const issuer = (await discovery()).issuer
      const now = Math.floor(Date.now() / 1000)
      return new SignJWT({ iss: clientId, sub: clientId, aud: issuer, iat: now, exp: now + 600, ...claims })
        .setProtectedHeader({ alg: 'RS512' })
        .sign(devicePrivateKey)
    }

    const register = (clientId: string) =>
      app.get(ClientStore).save({
        clientId,
        registrationAccessToken: `rat-${clientId}`,
        metadata: {},
        jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, `kid-${clientId}`)] },
        createdAt: new Date(),
      })

    it('answers with the fields the app reads and the non-BCSC process', async () => {
      const res = await lookup({ client_id: 'client-a', id_token_hint: await hintFor('client-a') }, EMULATOR_HOST)
      const body = res.body as AppResponse
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/application\/json/)
      expect(body.device_code).toEqual(expect.any(String))
      expect(body.user_code).toMatch(/^[A-Z]{8}$/)
      expect(body.expires_in).toEqual(expect.any(Number))
      expect(body.verification_options).toBe('back_check counter')
      expect(body.process).toBe(NON_BCSC_PROCESS)
      expect(body.evidence_upload_uri).toBe('http://10.0.2.2:3000/evidence')
      expect(body).not.toHaveProperty('verified_email')
      expect(body).not.toHaveProperty('video_service_hours')
      expect(violations('DeviceAuthorizationResponse', body)).toEqual([])
    })

    it('answers a registration the decision, token and userinfo calls serve', async () => {
      register('client-a')
      const hint = await hintFor('client-a', { ...FRED_CLAIMS, middle_name: 'Herman' })
      const authorized = await lookup({ client_id: 'client-a', id_token_hint: hint })
      const { user_code: userCode, device_code: deviceCode } = authorized.body as AppResponse

      await request(app.getHttpServer())
        .post(`${spec.servers[0].url}/verifications/${userCode}/decision`)
        .send({ channel: 'COUNTER', decision: 'APPROVE' })
        .expect(200)
      const { jwks_uri: jwksUri, token_endpoint: tokenEndpoint, userinfo_endpoint } = await discovery()
      const published = (await request(app.getHttpServer()).get(new URL(jwksUri).pathname)).body as JSONWebKeySet
      const tokens = await request(app.getHttpServer())
        .post(new URL(tokenEndpoint).pathname)
        .type('form')
        .send({ client_id: 'client-a', grant_type: DEVICE_CODE_GRANT, device_code: deviceCode })
        .expect(200)
      const { id_token: idToken, access_token: accessToken } = tokens.body as {
        id_token: string
        access_token: string
      }

      const claims = await encryptedClaims(idToken, devicePrivateKey, published)
      expect(claims).toMatchObject({
        family_name: 'Jones',
        given_name: 'Fred',
        bcsc_account_type: 'Other - no BC Services Card',
      })
      expect(claims).not.toHaveProperty('bcsc_card_type')
      // The app fills in the card type for a non-BCSC account itself (utils/id-token.ts).
      expect(violations('IdToken', { ...claims, bcsc_card_type: 'N/A' })).toEqual([])

      const info = await request(app.getHttpServer())
        .get(new URL(userinfo_endpoint).pathname)
        .set('Authorization', `Bearer ${accessToken}`)
        .buffer(true)
        .expect(200)
      const userinfo = await encryptedClaims(info.text, devicePrivateKey, published)
      expect(userinfo).toMatchObject({
        family_name: 'Jones',
        given_name: 'Fred',
        given_names: 'Fred Herman',
        birthdate: 'September 18, 1968',
        gender: 'unknown',
        address: { formatted: '2 Mystery Lane\nVictoria, BC  V8W 0A0' },
      })
      expect(userinfo).not.toHaveProperty('card_type')
      expect(userinfo).not.toHaveProperty('picture')
      // The app reads card_expiry as a long English date (UserInfoResponseData); the fake gives a future one.
      const expiry = userinfo.card_expiry as string
      expect(expiry).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/)
      expect(Date.parse(`${expiry} UTC`)).toBeGreaterThan(Date.now())
    })

    it('answers a hint sent with a card serial number, and one that is not a JWT, with invalid_parameter', async () => {
      const hint = await hintFor('client-a')
      const withCard = await lookup({ id_token_hint: hint, card_serial_number: 'C42606379' })
      expect([withCard.status, withCard.body]).toEqual([400, INVALID])
      const notJwt = await lookup({ id_token_hint: 'x.y.z' })
      expect([notJwt.status, notJwt.body]).toEqual([400, INVALID])
    })

    it('keeps two clients apart', async () => {
      const resA = await lookup({ client_id: 'client-a', id_token_hint: await hintFor('client-a') })
      const resB = await lookup({ client_id: 'client-b', id_token_hint: await hintFor('client-b') })
      const a = resA.body as AppResponse
      const b = resB.body as AppResponse
      expect([resA.status, resB.status]).toEqual([200, 200])
      expect(b.device_code).not.toBe(a.device_code)
      const codes = app.get(DeviceCodeStore)
      expect(codes.get(a.device_code)).toMatchObject({ clientId: 'client-a' })
      expect(codes.get(b.device_code)).toMatchObject({ clientId: 'client-b' })
      expect(codes.get(a.device_code)?.identityId).not.toBe(codes.get(b.device_code)?.identityId)
    })
  })

  it('keeps clients apart', async () => {
    const card = { card_serial_number: 'C82643367', birth_date: '1995-12-17' }
    const resA = await lookup({ ...card, client_id: 'client-a' })
    const resB = await lookup({ ...card, client_id: 'client-b' })
    expect([resA.status, resB.status]).toEqual([200, 200])
    const a = resA.body as AppResponse
    const b = resB.body as AppResponse
    expect(b.device_code).not.toBe(a.device_code)
    const codes = app.get(DeviceCodeStore)
    expect(codes.get(a.device_code)?.clientId).toBe('client-a')
    expect(codes.get(b.device_code)?.clientId).toBe('client-b')
    app.get(StoreResetService).reset('client-a')
    expect(codes.get(a.device_code)).toBeUndefined()
    expect(codes.get(b.device_code)?.clientId).toBe('client-b')
  })
})
