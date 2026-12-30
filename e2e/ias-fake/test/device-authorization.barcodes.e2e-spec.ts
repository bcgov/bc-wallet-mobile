import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import type { JSONWebKeySet } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStore, InMemoryDeviceCodeStore } from '../src/common/store/device-code.store.js'
import { StoreResetService } from '../src/common/store/store-reset.service.js'
import { AppConfig } from '../src/config/app-config.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { violations } from './drift/schemas.js'
import { encryptedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'
import { spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const API = spec.servers[0].url
const PHOTO = 'IDIM L3 Remote BCSC Photo Identity Verification'
const NON_PHOTO = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const EMULATOR_HOST = '10.0.2.2:3000'
const devicePrivateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

// The "not a BC Services Card" answer the app's isUnhandledCardNotFound reads.
const CARD_NOT_FOUND = { error: 'invalid_request', error_description: 'card_not_found' }
const INVALID_PARAMETER = { error: 'invalid_request', error_description: 'invalid_parameter' }

// TestUsers in bc-wallet-mobile e2e/src/constants.ts, the dob as the app sends it (YYYY-MM-DD).
const CARD_PERSONAS = [
  { id: 'shaggy', serial: 'C42606379', dob: '1998-11-14', first: 'Shaggy', last: 'Rogers', process: PHOTO },
  { id: 'velma', serial: 'C82643367', dob: '1995-12-17', first: 'Velma', last: 'Dinkley', process: PHOTO },
  { id: 'daphne', serial: 'C26444539', dob: '1980-09-22', first: 'Daphne', last: 'Blake', process: NON_PHOTO },
  { id: 'scrappy', serial: 'C30397560', dob: '2020-01-01', first: 'Scrappy', last: 'Doo', process: PHOTO },
]
const SHAGGY = CARD_PERSONAS[0]
const FRED_BIRTHDATE = '1968-09-18'

type Holder = { serial: string; dob: string; first: string; last: string }
type Entry = { route: string; status: number | null; scenario: string | null }
type AppResponse = {
  device_code: string
  user_code: string
  expires_in: number
  verification_options: string
  process: string
  evidence_upload_uri: string
  verified_email?: string
}

// The two barcodes as the app posts them after decoding the e2e card back (card-back.ts, then
// toDriversLicenseMetadata and buildBarcodePayload). The card prints the serial as Code 39; the app sends CODE_128.
const pdf417 = (holder: Holder) => ({
  type: 'PDF_417',
  content_type: 'AAMVA_3TRACK_PDF417',
  version: '',
  jurisdiction_version: '',
  iso_iin: '636028',
  customer_id: '',
  document_number: '2222222',
  family_name: holder.last.toUpperCase(),
  given_names: holder.first.toUpperCase(),
  birthdate: holder.dob,
  expires: '2031-01-01',
  address: {
    street_address: '910 GOVERNMENT ST',
    locality: 'VICTORIA',
    province: 'BC',
    postal_code: 'V8W 3Y8',
    country: '',
  },
})
const code128 = (holder: Holder) => ({ type: 'CODE_128', value: holder.serial })
const cardBack = (holder: Holder) => ({ barcodes: [pdf417(holder), code128(holder)] })

// Records every save, since DeviceCodeStore cannot be listed.
class RecordingDeviceCodeStore extends InMemoryDeviceCodeStore {
  readonly saved: DeviceCodeRecord[] = []

  save(record: DeviceCodeRecord) {
    this.saved.push(record)
    super.save(record)
  }
}

describe('barcode lookup (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let recorder: RecordingDeviceCodeStore

  beforeAll(async () => {
    app = await createTestApp({
      customize: (builder) =>
        builder
          .overrideProvider(AppConfig)
          .useValue(AppConfig.fromEnv({}))
          .overrideProvider(DeviceCodeStore)
          .useClass(RecordingDeviceCodeStore),
    })
    server = app.getHttpServer()
    recorder = app.get<RecordingDeviceCodeStore>(DeviceCodeStore)
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    recorder.saved.length = 0
  })

  afterAll(async () => {
    await app.close()
  })

  const barcodesPath = async (): Promise<string> => {
    const res = await request(server).get(DISCOVERY)
    return new URL((res.body as { barcodes_endpoint: string }).barcodes_endpoint).pathname
  }

  const scan = async (clientId: string, body: unknown, host?: string) =>
    request(server)
      .post(`${await barcodesPath()}/${clientId}`)
      .set(host ? { Host: host } : {})
      .send(body as object)

  const mint = async (fields: Record<string, unknown> = {}): Promise<Holder & { csn: string }> => {
    const res = await request(server)
      .post(`${API}/accounts`)
      .send({ cardType: 'STANDALONE', surname: 'MINTED', givenName1: 'MINA', gender: 'F', ...fields })
      .expect(200)
    const { csn, birthDate } = res.body as { csn: string; birthDate: string }
    return { csn, serial: csn, dob: birthDate, first: 'MINA', last: 'MINTED' }
  }

  const register = (clientId: string) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, `kid-${clientId}`)] },
      createdAt: new Date(),
    })

  const authorizeCsn = async (clientId: string, holder: Holder) => {
    const discovery = await request(server).get(DISCOVERY)
    const endpoint = (discovery.body as { device_authorization_endpoint: string }).device_authorization_endpoint
    const res = await request(server)
      .post(new URL(endpoint).pathname)
      .type('form')
      .send({
        response_type: 'device_code',
        client_id: clientId,
        scope: 'openid',
        card_serial_number: holder.serial,
        birth_date: holder.dob,
      })
      .expect(200)
    return res.body as AppResponse
  }

  const requestLog = async (query: string) =>
    ((await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }).requests

  describe('a card the fake knows', () => {
    it.each(CARD_PERSONAS)('answers $id with the fields the app reads', async (persona) => {
      const res = await scan('client-a', cardBack(persona))
      const body = res.body as AppResponse
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toMatch(/application\/json/)
      expect(body.device_code).toEqual(expect.any(String))
      expect(body.user_code).toMatch(/^[A-Z]{8}$/)
      expect(body.expires_in).toEqual(expect.any(Number))
      expect(body.process).toBe(persona.process)
      expect(body.verification_options).toEqual(expect.any(String))
      expect(body).not.toHaveProperty('verified_email')
      expect(violations('DeviceAuthorizationResponse', body)).toEqual([])
      expect(app.get(DeviceCodeStore).get(body.device_code)).toMatchObject({
        clientId: 'client-a',
        identityId: persona.id,
      })
    })

    it('builds the evidence URI from the request host', async () => {
      const res = await scan('client-a', cardBack(SHAGGY), EMULATOR_HOST)
      expect((res.body as AppResponse).evidence_upload_uri).toBe(`http://${EMULATOR_HOST}/evidence`)
    })

    it('resolves a holder created through the test API from the csn and birthDate it returned', async () => {
      const holder = await mint({ birthDate: '1990-05-17' })
      const res = await scan('client-a', cardBack(holder))
      expect(res.status).toBe(200)
      expect((res.body as AppResponse).process).toBe(PHOTO)
      expect(app.get(DeviceCodeStore).get((res.body as AppResponse).device_code)?.clientId).toBe('client-a')
    })

    it("resolves a holder created with Fred's birthdate through its own serial", async () => {
      const holder = await mint({ birthDate: FRED_BIRTHDATE })
      expect((await scan('client-a', cardBack(holder))).status).toBe(200)
    })

    it('reads the entries in either order', async () => {
      const reversed = { barcodes: [code128(SHAGGY), pdf417(SHAGGY)] }
      expect((await scan('client-a', reversed)).status).toBe(200)
    })

    it('reads a lower-case serial', async () => {
      const lower = { barcodes: [pdf417(SHAGGY), { type: 'CODE_128', value: SHAGGY.serial.toLowerCase() }] }
      expect((await scan('client-a', lower)).status).toBe(200)
    })

    it('keeps two clients scanning the same card apart', async () => {
      const resA = await scan('client-a', cardBack(SHAGGY))
      const resB = await scan('client-b', cardBack(SHAGGY))
      const a = resA.body as AppResponse
      const b = resB.body as AppResponse
      expect(b.device_code).not.toBe(a.device_code)
      expect(b.user_code).not.toBe(a.user_code)
      const codes = app.get(DeviceCodeStore)
      expect(codes.get(a.device_code)?.clientId).toBe('client-a')
      expect(codes.get(b.device_code)?.clientId).toBe('client-b')
      app.get(StoreResetService).reset('client-a')
      expect(codes.get(a.device_code)).toBeUndefined()
      expect(codes.get(b.device_code)?.clientId).toBe('client-b')
    })

    it('issues a code the decision and token calls serve', async () => {
      register('client-a')
      const { user_code: userCode, device_code: deviceCode } = (await scan('client-a', cardBack(SHAGGY)))
        .body as AppResponse
      await request(server)
        .post(`${API}/verifications/${userCode}/decision`)
        .send({ channel: 'COUNTER', decision: 'APPROVE' })
        .expect(200)

      const discovery = (await request(server).get(DISCOVERY)).body as { jwks_uri: string; token_endpoint: string }
      const published = (await request(server).get(new URL(discovery.jwks_uri).pathname)).body as JSONWebKeySet
      const tokens = await request(server)
        .post(new URL(discovery.token_endpoint).pathname)
        .type('form')
        .send({ client_id: 'client-a', grant_type: DEVICE_CODE_GRANT, device_code: deviceCode })
        .expect(200)
      const claims = await encryptedClaims((tokens.body as { id_token: string }).id_token, devicePrivateKey, published)
      expect(claims).toMatchObject({ family_name: 'Rogers', given_name: 'Shaggy' })
    })
  })

  describe('a card that is not a BC Services Card', () => {
    it.each([
      ['an unknown serial', { serial: 'C00000000', dob: SHAGGY.dob }],
      ["Shaggy's serial and another birthdate", { serial: SHAGGY.serial, dob: '1995-12-17' }],
      ["Fred's birthdate and a real serial", { serial: SHAGGY.serial, dob: FRED_BIRTHDATE }],
    ])('answers card_not_found for %s and saves no pending code', async (_name, fields) => {
      const res = await scan('client-a', cardBack({ ...SHAGGY, ...fields }))
      expect([res.status, res.body]).toEqual([400, CARD_NOT_FOUND])
      expect(recorder.saved).toEqual([])
    })

    it('answers a suspended card card_inactive and a cancelled card card_cancelled, saving nothing', async () => {
      const suspended = await mint()
      const cancelled = await mint()
      for (const [holder, cardEventType] of [
        [suspended, 'SUSPEND'],
        [cancelled, 'CANCEL'],
      ] as const) {
        const { user_code: userCode } = await authorizeCsn('client-a', holder)
        await request(server).post(`${API}/accounts/${userCode}/card-status`).send({ cardEventType }).expect(200)
      }
      recorder.saved.length = 0

      const inactive = await scan('client-a', cardBack(suspended))
      expect([inactive.status, inactive.body]).toEqual([
        400,
        { error: 'invalid_request', error_description: 'card_inactive' },
      ])
      const cancel = await scan('client-a', cardBack(cancelled))
      expect([cancel.status, cancel.body]).toEqual([
        400,
        { error: 'invalid_request', error_description: 'card_cancelled' },
      ])
      expect(recorder.saved).toEqual([])
    })

    it('answers the serial a renewal superseded card_renewed, saving nothing', async () => {
      const holder = await mint()
      const { user_code: userCode } = await authorizeCsn('client-a', holder)
      const renewed = await request(server)
        .post(`${API}/accounts/${userCode}/card-renewal`)
        .send({ cardExpiryDate: '2099-12-31' })
        .expect(200)
      expect((renewed.body as { registrationProcessType: string }).registrationProcessType).toBe('RENEW_SERVICES_CARD')
      const saved = recorder.saved.length

      const res = await scan('client-b', cardBack(holder))
      expect([res.status, res.body]).toEqual([400, { error: 'invalid_request', error_description: 'card_renewed' }])
      expect(recorder.saved).toHaveLength(saved)
    })
  })

  describe('a refused body', () => {
    it.each([
      ['one entry', { barcodes: [code128(SHAGGY)] }, { invalid_request: 'card_not_found' }],
      ['no barcodes', {}, { invalid_request: 'invalid_parameter' }],
      ['two CODE_128 entries', { barcodes: [code128(SHAGGY), code128(SHAGGY)] }, INVALID_PARAMETER],
      [
        'an empty PDF_417 birthdate',
        { barcodes: [{ ...pdf417(SHAGGY), birthdate: '' }, code128(SHAGGY)] },
        INVALID_PARAMETER,
      ],
    ])('answers 400 for %s and saves no pending code', async (_name, body, expected) => {
      const res = await scan('client-a', body)
      expect([res.status, res.body]).toEqual([400, expected])
      expect(recorder.saved).toEqual([])
    })
  })

  describe('scenarios', () => {
    const f503 = { status: 503, body: { error: 'temporarily_unavailable' } }

    it('fires a per-client fault on barcodes for that client only', async () => {
      const set = await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'barcodes', client_id: 'client-a', fault: f503, lifetime: 'once' })
        .expect(200)
      const scenarioId = (set.body as { id: string }).id

      const b = await scan('client-b', cardBack(SHAGGY))
      const a = await scan('client-a', cardBack(SHAGGY))
      expect(b.status).toBe(200)
      expect([a.status, a.body]).toEqual([503, f503.body])

      expect(recorder.saved.map((record) => record.clientId)).toEqual(['client-b'])
      expect(await requestLog('?client_id=client-a')).toEqual([
        expect.objectContaining({ route: 'barcodes', status: 503, scenario: scenarioId }),
      ])
      expect(await requestLog('?client_id=client-b')).toEqual([
        expect.objectContaining({ route: 'barcodes', status: 200, scenario: null }),
      ])
      expect((await requestLog('?unattributed=true')).filter((entry) => entry.route === 'barcodes')).toEqual([])
      const again = await scan('client-a', cardBack(SHAGGY))
      expect(again.status).toBe(200)
      expect(recorder.saved.map((record) => record.clientId)).toEqual(['client-b', 'client-a'])
      expect(await requestLog('?client_id=client-a')).toEqual([
        expect.objectContaining({ route: 'barcodes', status: 200, scenario: null }),
        expect.objectContaining({ route: 'barcodes', status: 503, scenario: scenarioId }),
      ])
    })
  })
})
