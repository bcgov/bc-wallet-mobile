import type { KeyObject } from 'node:crypto'
import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { importJWK, jwtVerify, SignJWT } from 'jose'
import request from 'supertest'

import {
  ADDRESS_UPDATE_OPTIONAL_LINES,
  ADDRESS_UPDATE_REQUIRED_FIELDS,
  CARD_EVENT_TYPES,
  CARD_RENEWAL_STRING_FIELDS,
  GENDER_CODES,
  REGISTRATION_PROCESS_TYPES,
} from '../src/app/test-api/dto/test-api.dto.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { decryptJwe } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'
import { requestValidator, responseProperties, responseValidator, spec } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const API = spec.servers[0].url
const STATUS_PATH = '/accounts/{usercode}/card-status'
const RENEWAL_PATH = '/accounts/{usercode}/card-renewal'
const ADDRESS_PATH = '/accounts/{csn}/address-update'
const IDS = ['client-a', 'client-b', 'client-c', 'client-d']
const [A, B, C, D] = IDS
// Clients C and D reuse the two device keys: nothing here depends on a key being unique to a client.
const KEYS = [DEVICE_KEY_A, DEVICE_KEY_B, DEVICE_KEY_A, DEVICE_KEY_B]
const privateKeys: Record<string, KeyObject> = Object.fromEntries(
  IDS.map((id, index) => [id, createPrivateKey({ key: KEYS[index], format: 'jwk' })])
)
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const T0 = new Date('2030-06-15T01:30:00Z')
const CREATED_AT = new Date('2020-01-02T03:04:05.000Z')
// The app's BCSCEvent and BCSCReason values for an approval, and the registration time above.
const AUTHORIZED = { bcsc_event: 'Authorization', bcsc_reason: 'Approved by Agent', bcsc_status_date: 1577934245 }
const GRANT_CARD_EXPIRY = 'June 14, 2035'
const SHAGGY_ADDRESS = '1 Fake Street\nVictoria, BC  V8W 0A0'
const MOVED = {
  cardAddressLine1: '9 Moved Rd',
  cardAddressLine2: 'KELOWNA BC',
  city: 'KELOWNA',
  province: 'BC',
  postalCode: 'V1V 1V1',
}
const MOVED_ADDRESS = '9 Moved Rd\nKELOWNA, BC  V1V 1V1'
// AppEventCode.CARD_INACTIVE and CARD_CANCELLED, as the app's axios-error-utils reads them.
const CARD_INACTIVE = { error: 'invalid_request', error_description: 'card_inactive' }
const CARD_CANCELLED = { error: 'invalid_request', error_description: 'card_cancelled' }
const CARD_RENEWED = { error: 'invalid_request', error_description: 'card_renewed' }
const CARD_REPLACED = { error: 'invalid_request', error_description: 'card_replaced' }
const CARD_NOT_FOUND = { error: 'invalid_request', error_description: 'card_not_found' }

type Discovery = {
  token_endpoint: string
  userinfo_endpoint: string
  device_authorization_endpoint: string
  jwks_uri: string
  issuer: string
}
type Jwk = Record<string, string>
type TokenBody = { access_token: string; refresh_token: string; id_token: string }
type Claims = Record<string, unknown>
type Person = { csn: string; birthdate: string }
type Registration = { deviceCode: string; userCode: string }
type Code = Pick<Registration, 'userCode'>
type Issued = TokenBody & Registration
type Entry = { route: string; status: number | null; scenario: string | null }
type RenewalBody = { csn: string; registrationProcessType: string }
type AddressBody = { csn: string; incomingAddressUpdateId: number; status: string }

const minutesFrom = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000)
const seconds = (date: Date) => Math.floor(date.getTime() / 1000)
const NO_REGISTRATION: Code = { userCode: 'NOSUCHCODE' }
const dashed = (usercode: string) => `${usercode.slice(0, 4)}-${usercode.slice(4)}`.toLowerCase()

describe('test API: card status, card renewal and address update (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let jwk: Jwk

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    jwk = ((await request(server).get(new URL(discovery.jwks_uri).pathname)).body as { keys: Jwk[] }).keys[0]
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
    for (const id of [A, B, C]) register(id)
    setClock(T0)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const register = (clientId: string, createdAt = CREATED_AT) =>
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(KEYS[IDS.indexOf(clientId)], `device-key-${clientId.at(-1)}`)] },
      createdAt,
    })

  // Only Date is replaced, so sockets and supertest keep running on real timers.
  const setClock = (at: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at)
  }

  const path = (url: string) => new URL(url).pathname

  const clientAssertion = (clientId: string) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS512' })
      .setIssuer(clientId)
      .setSubject(clientId)
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .sign(privateKeys[clientId])

  const verified = async (jws: string): Promise<Claims> => {
    const { payload } = await jwtVerify(jws, await importJWK(jwk), { algorithms: ['RS512'], currentDate: new Date() })
    return payload
  }

  const approve = (registration: Registration) =>
    request(server)
      .post(`${API}/verifications/${registration.userCode}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)

  // The app on one device: its token calls, and the claims it decrypts.
  const deviceFor = (clientId: string) => {
    const tokenRequest = async (fields: Record<string, string>) =>
      request(server)
        .post(path(discovery.token_endpoint))
        .type('form')
        .send({
          client_id: clientId,
          client_assertion_type: ASSERTION_TYPE,
          client_assertion: await clientAssertion(clientId),
          ...fields,
        })

    const authorizeRaw = (person: Person) =>
      request(server)
        .post(path(discovery.device_authorization_endpoint))
        .type('form')
        .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })

    const authorize = async (person: Person): Promise<Registration> => {
      const res = await authorizeRaw(person).expect(200)
      const body = res.body as { device_code: string; user_code: string }
      return { deviceCode: body.device_code, userCode: body.user_code }
    }

    const exchange = async (registration: Registration): Promise<Issued> => {
      const res = await tokenRequest({
        grant_type: DEVICE_CODE_GRANT,
        device_code: registration.deviceCode,
        code: registration.userCode,
      })
      expect(res.status).toBe(200)
      return { ...(res.body as TokenBody), ...registration }
    }

    const issue = async (person: Person = SHAGGY): Promise<Issued> => {
      const registration = await authorize(person)
      await approve(registration)
      return exchange(registration)
    }

    const refresh = async (token: TokenBody): Promise<TokenBody> => {
      const res = await tokenRequest({ grant_type: 'refresh_token', refresh_token: token.refresh_token })
      expect(res.status).toBe(200)
      return res.body as TokenBody
    }

    const userinfo = async (token: TokenBody): Promise<Claims> => {
      const res = await request(server)
        .get(path(discovery.userinfo_endpoint))
        .set('Authorization', `Bearer ${token.access_token}`)
        .buffer(true)
      expect(res.status).toBe(200)
      return verified(decryptJwe(res.text, privateKeys[clientId]).plaintext)
    }

    const idToken = async (token: TokenBody): Promise<Claims> =>
      verified(decryptJwe(token.id_token, privateKeys[clientId]).plaintext)

    return { authorizeRaw, authorize, exchange, issue, refresh, userinfo, idToken }
  }
  const devA = deviceFor(A)
  const devB = deviceFor(B)
  const devC = deviceFor(C)
  const devD = deviceFor(D)
  type Device = ReturnType<typeof deviceFor>

  const appView = (claims: Claims) => ({
    bcsc_event: claims.bcsc_event,
    bcsc_reason: claims.bcsc_reason,
    bcsc_status_date: claims.bcsc_status_date,
    bcsc_devices_count: claims.bcsc_devices_count,
  })

  const cardStatus = ({ userCode }: Code, body?: unknown) => {
    const req = request(server).post(`${API}/accounts/${userCode}/card-status`)
    return body === undefined ? req : req.send(body as object)
  }

  const renewal = ({ userCode }: Code, body?: unknown) => {
    const req = request(server).post(`${API}/accounts/${userCode}/card-renewal`)
    return body === undefined ? req : req.send(body as object)
  }

  const addressUpdate = (csn: string, body?: unknown) => {
    const req = request(server).post(`${API}/accounts/${csn}/address-update`)
    return body === undefined ? req : req.send(body as object)
  }

  const toggleMobileApp = ({ userCode }: Code) =>
    request(server).post(`${API}/accounts/mobile-app/${userCode}/status`).send({ reason: 'REM123' }).expect(200)

  const expireMobileApp = ({ userCode }: Code) =>
    request(server)
      .post(`${API}/accounts/mobile-app/${userCode}/expiry`)
      .send({ expiryDate: '2020-01-01T00:00:00Z' })
      .expect(200)

  const createAccount = async (body: object = {}) =>
    (
      await request(server)
        .post(`${API}/accounts`)
        .send({ cardType: 'COMBO', birthDate: '1990-01-01', ...body })
        .expect(200)
    ).body as { csn: string; birthDate: string }

  const log = async (query: string) =>
    ((await request(server).get(`/__fake/requests${query}`)).body as { requests: Entry[] }).requests.reverse()

  const expectEmpty = (res: request.Response, status: number) => {
    expect(res.status).toBe(status)
    expect(res.text).toBe('')
  }

  const expectInvalid = (res: request.Response) => {
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'invalid_request', message: expect.any(String) as string })
  }

  const expectAuthorizeError = async (device: Device, person: Person, error: object) => {
    const res = await device.authorizeRaw(person)
    expect(res.status).toBe(400)
    expect(res.body).toEqual(error)
  }

  describe('the OpenAPI contract', () => {
    const properties = (schema: string) => Object.keys(spec.components.schemas[schema].properties ?? {})
    const required = (schema: string) => spec.components.schemas[schema].required as string[]

    it('documents 200, 400, 401 and 403 for the three paths, and the fake answers only documented codes', async () => {
      const documented = (specPath: string) => Object.keys(spec.paths[specPath].post?.responses ?? {})
      for (const specPath of [STATUS_PATH, RENEWAL_PATH, ADDRESS_PATH]) {
        expect(documented(specPath).sort()).toEqual(['200', '400', '401', '403'])
      }

      const registered = await devA.issue()
      const served: [string, request.Response[]][] = [
        [
          ADDRESS_PATH,
          [
            await addressUpdate(SHAGGY.csn, MOVED),
            await addressUpdate(SHAGGY.csn, {}),
            await addressUpdate('NOSUCHCSN', MOVED),
          ],
        ],
        [
          RENEWAL_PATH,
          [
            await renewal(registered, { cardExpiryDate: '2035-06-15' }),
            await renewal(registered, {}),
            await renewal(NO_REGISTRATION, { cardExpiryDate: '2035-06-15' }),
          ],
        ],
        [
          STATUS_PATH,
          [
            await cardStatus(registered, { cardEventType: 'SUSPEND' }),
            await cardStatus(registered, {}),
            await cardStatus(NO_REGISTRATION, { cardEventType: 'SUSPEND' }),
          ],
        ],
      ]
      for (const [specPath, responses] of served) {
        expect(responses.map((res) => res.status)).toEqual([200, 400, 400])
        for (const res of responses) expect(documented(specPath)).toContain(String(res.status))
      }
    })

    it('keeps the fake constants equal to the spec', () => {
      expect([...CARD_EVENT_TYPES]).toEqual(spec.components.schemas.CardEventType.enum)
      expect([...REGISTRATION_PROCESS_TYPES]).toEqual(
        spec.components.schemas.CardRenewalResponse.properties?.registrationProcessType.enum
      )
      expect([...CARD_RENEWAL_STRING_FIELDS].sort()).toEqual(
        properties('CardRenewalRequest')
          .filter((name) => name !== 'cardExpiryDate')
          .sort()
      )
      expect([...ADDRESS_UPDATE_REQUIRED_FIELDS].sort()).toEqual([...required('AddressUpdateRequest')].sort())
      expect(
        [...ADDRESS_UPDATE_REQUIRED_FIELDS, ...ADDRESS_UPDATE_OPTIONAL_LINES, 'cardAddressEffectiveDate'].sort()
      ).toEqual(properties('AddressUpdateRequest').sort())
      expect(required('CardRenewalRequest')).toEqual(['cardExpiryDate'])
      expect([...GENDER_CODES]).toEqual(['M', 'F', 'X', 'U'])
    })

    it('agrees with the schema: the fake answers 200 to a body the schema accepts and 400 to one it refuses', async () => {
      const registered = await devA.issue()
      const cases: [string, object, number, (body: object) => request.Test][] = [
        [ADDRESS_PATH, MOVED, 200, (body) => addressUpdate(SHAGGY.csn, body)],
        [ADDRESS_PATH, { ...MOVED, city: undefined }, 400, (body) => addressUpdate(SHAGGY.csn, body)],
        [RENEWAL_PATH, { cardExpiryDate: '2035-06-15', gender: 'U' }, 200, (body) => renewal(registered, body)],
        [RENEWAL_PATH, {}, 400, (body) => renewal(registered, body)],
        [STATUS_PATH, { cardEventType: 'SUSPEND' }, 200, (body) => cardStatus(registered, body)],
        [STATUS_PATH, { cardEventType: 'DELETE' }, 400, (body) => cardStatus(registered, body)],
      ]
      for (const [specPath, body, status, send] of cases) {
        expect([specPath, requestValidator(specPath)(body)]).toEqual([specPath, status === 200])
        expect([specPath, (await send(body)).status]).toEqual([specPath, status])
      }
    })

    it('answers the renewal and the address update with exactly the schema properties', async () => {
      const registered = await devA.issue()
      const renewed = await renewal(registered, { cardExpiryDate: '2035-06-15' })
      expect(responseValidator(RENEWAL_PATH)(renewed.body)).toBe(true)
      expect(Object.keys(renewed.body as object).sort()).toEqual(responseProperties(RENEWAL_PATH).sort())

      const updated = await addressUpdate((renewed.body as RenewalBody).csn, MOVED)
      expect(responseValidator(ADDRESS_PATH)(updated.body)).toBe(true)
      expect(Object.keys(updated.body as object).sort()).toEqual(responseProperties(ADDRESS_PATH).sort())
    })
  })

  describe('POST /accounts/{usercode}/card-status', () => {
    it('answers 200 with an empty body, resolving a dashed lower-case usercode', async () => {
      const registered = await devA.issue()
      expectEmpty(await cardStatus({ userCode: dashed(registered.userCode) }, { cardEventType: 'SUSPEND' }), 200)
    })

    it('walks every allowed transition and refuses every other with an empty 400', async () => {
      const registered = await devA.issue()
      const send = async (cardEventType: string) => (await cardStatus(registered, { cardEventType })).status
      const sequence: [string, number][] = [
        ['UNSUSPEND', 400],
        ['SUSPEND', 200],
        ['SUSPEND', 400],
        ['UNSUSPEND', 200],
        ['SUSPEND', 200],
        ['CANCEL', 200],
        ['SUSPEND', 400],
        ['UNSUSPEND', 400],
        ['CANCEL', 400],
      ]
      for (const [event, status] of sequence) expect([event, await send(event)]).toEqual([event, status])
    })

    it('cancels an Activated card directly', async () => {
      const registered = await devA.issue()
      expectEmpty(await cardStatus(registered, { cardEventType: 'CANCEL' }), 200)
    })

    it.each([
      ['missing', {}],
      ['lower-case', { cardEventType: 'suspend' }],
      ['null', { cardEventType: null }],
      ['a number', { cardEventType: 1 }],
      ['unknown', { cardEventType: 'DELETE' }],
    ])('answers 400 with an error body when the event is %s, and changes nothing', async (_name, body) => {
      const registered = await devA.issue()
      expectInvalid(await cardStatus(registered, body))
      expectEmpty(await cardStatus(registered, { cardEventType: 'UNSUSPEND' }), 400)
    })

    it('answers 400 with an error body for no body, and validates the body before the usercode', async () => {
      const registered = await devA.issue()
      expectInvalid(await cardStatus(registered))
      expectInvalid(await cardStatus(NO_REGISTRATION, {}))
    })

    it('answers 400 with an empty body for an unknown usercode', async () => {
      expectEmpty(await cardStatus(NO_REGISTRATION, { cardEventType: 'SUSPEND' }), 400)
    })

    it.each(['pending', 'completed'])(
      'resolves a %s registration, whose client need not be registered',
      async (state) => {
        const registration = await devA.authorize(SHAGGY)
        if (state === 'completed') {
          await approve(registration)
          const issued = await devA.exchange(registration)
          await devA.refresh(issued)
        }
        app.get(ClientStore).delete(A)
        expectEmpty(await cardStatus(registration, { cardEventType: 'SUSPEND' }), 200)
      }
    )
  })

  describe('POST /accounts/{usercode}/card-renewal', () => {
    it('answers a later expiry with a fresh serial that authorizes, and the RENEW process', async () => {
      const registered = await devA.issue()
      const res = await renewal(registered, { cardExpiryDate: '2035-06-15' })
      expect(res.status).toBe(200)
      const body = res.body as RenewalBody
      expect(Object.keys(body).sort()).toEqual(['csn', 'registrationProcessType'])
      expect(body.registrationProcessType).toBe('RENEW_SERVICES_CARD')
      expect(body.csn).toMatch(/^[A-Z0-9]{3,15}$/)
      expect(body.csn).not.toBe(SHAGGY.csn)
      await devB.authorizeRaw({ csn: body.csn, birthdate: SHAGGY.birthdate }).expect(200)
    })

    it('replaces with the card expiry that POST /accounts gave, and renews past it', async () => {
      const created = await createAccount()
      const holder = { csn: created.csn, birthdate: created.birthDate }
      const registered = await devA.issue(holder)

      const refused = await renewal(registered, { cardExpiryDate: '2035-06-14' })
      expectEmpty(refused, 400)

      const replaced = await renewal(registered, { cardExpiryDate: '2035-06-15' })
      expect((replaced.body as RenewalBody).registrationProcessType).toBe('REPLACE_SERVICES_CARD')
      const renewed = await renewal(registered, { cardExpiryDate: '2035-06-16' })
      expect((renewed.body as RenewalBody).registrationProcessType).toBe('RENEW_SERVICES_CARD')

      await expectAuthorizeError(devB, holder, CARD_REPLACED)
      await expectAuthorizeError(devB, { ...holder, csn: (replaced.body as RenewalBody).csn }, CARD_RENEWED)
      await devB.authorizeRaw({ csn: (renewed.body as RenewalBody).csn, birthdate: holder.birthdate }).expect(200)
    })

    it.each([
      ['today', '2030-06-15'],
      ['yesterday', '2030-06-14'],
    ])('refuses %s for a persona with no stored expiry, with an empty 400', async (_name, cardExpiryDate) => {
      const registered = await devA.issue()
      expectEmpty(await renewal(registered, { cardExpiryDate }), 400)
    })

    it('renews with the stored expiry for a Deactivated card, and refuses a Suspended one', async () => {
      const created = await createAccount()
      const holder = { csn: created.csn, birthdate: created.birthDate }
      const registered = await devA.issue(holder)
      await cardStatus(registered, { cardEventType: 'SUSPEND' }).expect(200)
      expectEmpty(await renewal(registered, { cardExpiryDate: '2035-06-15' }), 400)
      expectEmpty(await renewal(registered, { cardExpiryDate: '2040-01-01' }), 400)

      await cardStatus(registered, { cardEventType: 'CANCEL' }).expect(200)
      const res = await renewal(registered, { cardExpiryDate: '2035-06-15' })
      expect((res.body as RenewalBody).registrationProcessType).toBe('RENEW_SERVICES_CARD')
    })

    it.each([
      ['not a date', { cardExpiryDate: '15/06/2035' }],
      ['impossible', { cardExpiryDate: '2035-02-30' }],
      ['null', { cardExpiryDate: null }],
      ['a number', { cardExpiryDate: 20350615 }],
    ])('answers 400 with an error body when the date is %s', async (_name, body) => {
      const registered = await devA.issue()
      expectInvalid(await renewal(registered, body))
    })

    it.each([
      ['a null given name', { givenName1: null }],
      ['a numeric postal code', { postalCode: 12345 }],
    ])('answers 400 with an error body for %s, and changes nothing', async (_name, extra) => {
      const registered = await devA.issue()
      expectInvalid(await renewal(registered, { cardExpiryDate: '2035-06-15', ...extra }))
      await devB.authorizeRaw(SHAGGY).expect(200)
    })

    // The same empty 400 as a refused state.
    it.each([
      ['a missing date', {}],
      ['a blank surname', { cardExpiryDate: '2035-06-15', surname: ' ' }],
      ['a blank address line', { cardExpiryDate: '2035-06-15', cardAddressLine2: '' }],
      ['a gender outside M, F, X and U', { cardExpiryDate: '2035-06-15', gender: 'Z' }],
      ['a lower-case gender', { cardExpiryDate: '2035-06-15', gender: 'm' }],
    ])('answers 400 with an empty body for %s, and changes nothing', async (_name, body) => {
      const registered = await devA.issue()
      expectEmpty(await renewal(registered, body), 400)
      await devB.authorizeRaw(SHAGGY).expect(200)
    })

    it('answers an empty 400 for an unknown usercode, and an error body for no body at all', async () => {
      expectEmpty(await renewal(NO_REGISTRATION, {}), 400)
      expectEmpty(await renewal(NO_REGISTRATION, { cardExpiryDate: '2035-06-15' }), 400)
      expectInvalid(await renewal(NO_REGISTRATION))
    })
  })

  describe('POST /accounts/{csn}/address-update', () => {
    it('answers Received with the upper-cased serial and a positive 31-bit integer id', async () => {
      const res = await addressUpdate(SHAGGY.csn.toLowerCase(), MOVED)
      expect(res.status).toBe(200)
      const body = res.body as AddressBody
      expect(Object.keys(body).sort()).toEqual(['csn', 'incomingAddressUpdateId', 'status'])
      expect(body.csn).toBe(SHAGGY.csn)
      expect(body.status).toBe('Received')
      expect(Number.isSafeInteger(body.incomingAddressUpdateId)).toBe(true)
      expect(body.incomingAddressUpdateId).toBeGreaterThan(0)
      expect(body.incomingAddressUpdateId).toBeLessThan(2 ** 31)
    })

    it('accepts lines 2 to 4 and a future effective date, and applies the address at once', async () => {
      const issued = await devA.issue()
      const body = { ...MOVED, cardAddressLine2: 'KELOWNA BC', cardAddressEffectiveDate: '2099-01-01' }
      expect(requestValidator(ADDRESS_PATH)(body)).toBe(true)
      await addressUpdate(SHAGGY.csn, body).expect(200)
      expect((await devA.userinfo(issued)).address).toEqual({ formatted: MOVED_ADDRESS })
    })

    it.each(['cardAddressLine1', 'city', 'province', 'postalCode'])(
      'answers 400 with an error body when %s is missing or blank, and changes nothing',
      async (field) => {
        const issued = await devA.issue()
        expectInvalid(await addressUpdate(SHAGGY.csn, { ...MOVED, [field]: undefined }))
        expectInvalid(await addressUpdate(SHAGGY.csn, { ...MOVED, [field]: '  ' }))
        expect((await devA.userinfo(issued)).address).toEqual({ formatted: SHAGGY_ADDRESS })
      }
    )

    it('answers 400 with an error body for a bad effective date or a non-string line', async () => {
      expectInvalid(await addressUpdate(SHAGGY.csn, { ...MOVED, cardAddressEffectiveDate: '2030-02-30' }))
      expectInvalid(await addressUpdate(SHAGGY.csn, { ...MOVED, cardAddressLine3: 3 }))
      expectInvalid(await addressUpdate('NOSUCHCSN', {}))
    })

    it('answers 400 with an empty body for an unknown serial, and applies to a cancelled card', async () => {
      expectEmpty(await addressUpdate('NOSUCHCSN', MOVED), 400)
      const issued = await devA.issue()
      await cardStatus(issued, { cardEventType: 'CANCEL' }).expect(200)
      await addressUpdate(SHAGGY.csn, MOVED).expect(200)
      expect((await devA.userinfo(issued)).address).toEqual({ formatted: MOVED_ADDRESS })
    })
  })

  describe('what the app sees', () => {
    it('suspends, unsuspends and cancels: device authorization answers card_inactive then card_cancelled, and nothing else changes', async () => {
      const issued = await devA.issue()
      const unchanged = { ...AUTHORIZED, bcsc_devices_count: 1 }

      await cardStatus(issued, { cardEventType: 'SUSPEND' }).expect(200)
      for (const device of [devA, devB]) await expectAuthorizeError(device, SHAGGY, CARD_INACTIVE)
      await expectAuthorizeError(devB, { ...SHAGGY, birthdate: '1999-01-01' }, CARD_NOT_FOUND)
      const suspended = await devA.refresh(issued)
      expect(appView(await devA.idToken(suspended))).toEqual(unchanged)
      expect((await devA.userinfo(suspended)).card_expiry).toBe(GRANT_CARD_EXPIRY)

      await cardStatus(issued, { cardEventType: 'UNSUSPEND' }).expect(200)
      await devB.authorizeRaw(SHAGGY).expect(200)

      await cardStatus(issued, { cardEventType: 'CANCEL' }).expect(200)
      for (const device of [devA, devB]) await expectAuthorizeError(device, SHAGGY, CARD_CANCELLED)
      const cancelled = await devA.refresh(suspended)
      expect(appView(await devA.idToken(cancelled))).toEqual(unchanged)
      await devA.userinfo(cancelled)
    })

    it('changes the address for every client of the persona, the token claims not at all', async () => {
      const a = await devA.issue()
      const b = await devB.issue()
      await addressUpdate(SHAGGY.csn, MOVED).expect(200)
      for (const [issued, device] of [
        [a, devA],
        [b, devB],
      ] as const) {
        expect((await device.userinfo(issued)).address).toEqual({ formatted: MOVED_ADDRESS })
        expect(appView(await device.idToken(await device.refresh(issued)))).toEqual({
          ...AUTHORIZED,
          bcsc_devices_count: 2,
        })
      }
    })

    it('renews with an address update first: the printed address comes back, names change, and the event reaches every client of the persona', async () => {
      const a = await devA.issue()
      const b = await devB.issue()
      const c = await devC.issue()
      await toggleMobileApp(b)
      await expireMobileApp(c)

      setClock(minutesFrom(T0, 10))
      await addressUpdate(SHAGGY.csn, MOVED).expect(200)
      expect((await devA.userinfo(a)).address).toEqual({ formatted: MOVED_ADDRESS })

      const renewedAt = minutesFrom(T0, 20)
      setClock(renewedAt)
      const res = await renewal(a, { cardExpiryDate: '2035-06-15', surname: 'Roe', givenName2: 'Rae' })
      const { csn, registrationProcessType } = res.body as RenewalBody
      expect(registrationProcessType).toBe('RENEW_SERVICES_CARD')

      const names = { family_name: 'Roe', given_name: 'Shaggy', given_names: 'Shaggy Rae', display_name: 'Shaggy Roe' }
      const renewed = {
        bcsc_event: 'Renewal',
        bcsc_reason: 'Renewed by Card Renew',
        bcsc_status_date: seconds(renewedAt),
      }
      const refreshedA = await devA.refresh(a)
      expect(appView(await devA.idToken(refreshedA))).toEqual({ ...renewed, bcsc_devices_count: 2 })
      expect(await devA.idToken(refreshedA)).toMatchObject({ family_name: 'Roe', given_name: 'Shaggy' })
      expect(await devA.userinfo(refreshedA)).toMatchObject({
        ...names,
        address: { formatted: SHAGGY_ADDRESS },
        card_expiry: GRANT_CARD_EXPIRY,
      })

      const refreshedB = await devB.refresh(b)
      expect(appView(await devB.idToken(refreshedB))).toEqual({ ...renewed, bcsc_devices_count: 2 })

      const refreshedC = await devC.refresh(c)
      expect(appView(await devC.idToken(refreshedC))).toMatchObject({
        bcsc_event: 'Expire',
        bcsc_reason: 'Expired by System',
        bcsc_devices_count: 2,
      })

      setClock(minutesFrom(T0, 30))
      register(D, new Date())
      const d = await devD.issue({ csn, birthdate: SHAGGY.birthdate })
      expect(appView(await devD.idToken(d))).toEqual({
        bcsc_event: 'Authorization',
        bcsc_reason: 'Approved by Agent',
        bcsc_status_date: seconds(minutesFrom(T0, 30)),
        bcsc_devices_count: 3,
      })
    })

    it('replaces a card: Replace is reported, the old serial answers card_replaced, the usercode reaches the new card, and the two resets differ', async () => {
      const created = await createAccount({ givenName1: 'Casey' })
      const person = { csn: created.csn, birthdate: created.birthDate }
      const issued = await devA.issue(person)

      setClock(minutesFrom(T0, 5))
      const res = await renewal(issued, { cardExpiryDate: '2035-06-15' })
      const next = { csn: (res.body as RenewalBody).csn, birthdate: person.birthdate }
      expect((res.body as RenewalBody).registrationProcessType).toBe('REPLACE_SERVICES_CARD')

      const refreshed = await devA.refresh(issued)
      expect(appView(await devA.idToken(refreshed))).toEqual({
        bcsc_event: 'Replace',
        bcsc_reason: 'Replaced by Card Replace',
        bcsc_status_date: seconds(minutesFrom(T0, 5)),
        bcsc_devices_count: 1,
      })

      await expectAuthorizeError(devB, person, CARD_REPLACED)
      expectEmpty(await addressUpdate(person.csn, MOVED), 400)
      await addressUpdate(next.csn, MOVED).expect(200)

      await cardStatus(issued, { cardEventType: 'SUSPEND' }).expect(200)
      await expectAuthorizeError(devB, next, CARD_INACTIVE)
      await expectAuthorizeError(devB, person, CARD_REPLACED)
      await expectAuthorizeError(devB, { ...person, birthdate: '1999-01-01' }, CARD_NOT_FOUND)

      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)
      await expectAuthorizeError(devB, next, CARD_INACTIVE)
      await expectAuthorizeError(devB, person, CARD_REPLACED)

      await request(server).post('/__fake/reset').expect(204)
      await expectAuthorizeError(devB, next, CARD_NOT_FOUND)
      await expectAuthorizeError(devB, person, CARD_NOT_FOUND)
    })

    it('authorizes a cancelled card again once it is renewed', async () => {
      const created = await createAccount()
      const person = { csn: created.csn, birthdate: created.birthDate }
      const registered = await devA.issue(person)
      await cardStatus(registered, { cardEventType: 'CANCEL' }).expect(200)
      await expectAuthorizeError(devB, person, CARD_CANCELLED)

      const res = await renewal(registered, { cardExpiryDate: '2040-01-01' })
      expect((res.body as RenewalBody).registrationProcessType).toBe('RENEW_SERVICES_CARD')
      await devB.authorizeRaw({ csn: (res.body as RenewalBody).csn, birthdate: person.birthdate }).expect(200)
    })

    it('keeps two personas of one client apart: no event leaks, and only the owning renewal reactivates the app', async () => {
      const shaggy = await devA.issue(SHAGGY)
      const velma = await devA.issue(VELMA)
      await toggleMobileApp(velma)

      setClock(minutesFrom(T0, 10))
      await renewal(shaggy, { cardExpiryDate: '2035-06-15' }).expect(200)
      const shaggyView = appView(await devA.idToken(await devA.refresh(shaggy)))
      const velmaView = appView(await devA.idToken(await devA.refresh(velma)))
      expect(shaggyView).toMatchObject({ bcsc_event: 'Renewal', bcsc_devices_count: 0 })
      expect(velmaView).toEqual({ ...AUTHORIZED, bcsc_devices_count: 0 })

      setClock(minutesFrom(T0, 20))
      await renewal(velma, { cardExpiryDate: '2035-06-15' }).expect(200)
      const velmaAfter = appView(await devA.idToken(await devA.refresh(velma)))
      expect(velmaAfter).toMatchObject({ bcsc_event: 'Renewal', bcsc_devices_count: 1 })
      expect(velmaAfter.bcsc_status_date).toBe(seconds(minutesFrom(T0, 20)))
    })
  })

  describe('failures leave the state intact', () => {
    it('keeps the card as it was after a refused renewal', async () => {
      const issued = await devA.issue()
      expectEmpty(await renewal(issued, { cardExpiryDate: '2030-06-15' }), 400)
      await devB.authorizeRaw(SHAGGY).expect(200)
      expect(appView(await devA.idToken(await devA.refresh(issued)))).toEqual({
        ...AUTHORIZED,
        bcsc_devices_count: 1,
      })
    })

    it('answers a once 503 on the renewal without renewing, then renews on the retry, and logs both under the client', async () => {
      const issued = await devA.issue()
      await request(server)
        .put('/__fake/scenarios')
        .send({
          route: 'test_api_card_renewal',
          usercode: dashed(issued.userCode),
          fault: { status: 503 },
          lifetime: 'once',
        })
        .expect(200)

      expect((await renewal(issued, { cardExpiryDate: '2035-06-15' })).status).toBe(503)
      await devB.authorizeRaw(SHAGGY).expect(200)

      const retry = await renewal(issued, { cardExpiryDate: '2035-06-15' })
      expect(retry.status).toBe(200)
      await expectAuthorizeError(devB, SHAGGY, CARD_RENEWED)

      const entries = (await log(`?client_id=${A}`)).filter((entry) => entry.route === 'test_api_card_renewal')
      expect(entries.map((entry) => entry.status)).toEqual([503, 200])
    })

    it('does not let a usercode fault reach the address update, which is unattributed, but lets a global one', async () => {
      const issued = await devA.issue()
      const put = (target: object) =>
        request(server)
          .put('/__fake/scenarios')
          .send({ route: 'test_api_address_update', ...target, fault: { status: 503 }, lifetime: 'sticky' })
      await put({ usercode: issued.userCode }).expect(200)
      await addressUpdate(SHAGGY.csn, MOVED).expect(200)

      await put({ global: true }).expect(200)
      expect((await addressUpdate(SHAGGY.csn, MOVED)).status).toBe(503)
      const entries = (await log('?unattributed=true')).filter((entry) => entry.route === 'test_api_address_update')
      expect(entries.map((entry) => entry.status)).toEqual([200, 503])
    })
  })
})
