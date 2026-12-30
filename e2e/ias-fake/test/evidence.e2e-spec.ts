import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const A = 'client-a'
const B = 'client-b'
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const SHAGGY = { csn: 'C42606379', birthdate: '1998-11-14' }
const VELMA_ADDRESS = 'velma.dinkley@example.test'
// Hand-written (first and last character of the local part kept), not computed by the fake.
const VELMA_MASKED = 'v***********y@example.test'
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

type Discovery = { evidence_endpoint: string; device_authorization_endpoint: string }
type Created = { email_address: string; email_address_id: number }
type Entry = { route: string; status: number | null }
type Registration = { deviceCode: string; clientId: string; bearer: string }

describe('evidence emails (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let evidencePath: string
  let devicecodePath: string

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    const discovery = (await request(server).get(DISCOVERY)).body as Discovery
    evidencePath = new URL(discovery.evidence_endpoint).pathname
    devicecodePath = new URL(discovery.device_authorization_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  // The app's pre-verification JWT carries these two claims (createPreVerificationJWT in useEvidenceApi.tsx).
  const preVerificationJwt = (claims: Record<string, string>) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS512' }).sign(privateKey)

  const deviceAuthorization = (clientId: string, person = VELMA) =>
    request(server)
      .post(devicecodePath)
      .type('form')
      .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })

  const register = async (clientId: string, person = VELMA): Promise<Registration> => {
    const res = await deviceAuthorization(clientId, person).expect(200)
    const deviceCode = (res.body as { device_code: string }).device_code
    const bearer = await preVerificationJwt({ client_id: clientId, device_code: deviceCode })
    return { deviceCode, clientId, bearer }
  }

  const verifiedEmail = async (clientId: string, person = VELMA) =>
    (await deviceAuthorization(clientId, person).expect(200)).body as { verified_email?: string }

  const add = (registration: Registration, body: unknown = { email_address: VELMA_ADDRESS }) =>
    request(server)
      .post(`${evidencePath}/v1/emails`)
      .set('Authorization', `Bearer ${registration.bearer}`)
      .send(body as object)

  const confirm = (registration: Registration, id: number | string, body: unknown = { verification_code: '123456' }) =>
    request(server)
      .put(`${evidencePath}/v1/emails/${id}`)
      .set('Authorization', `Bearer ${registration.bearer}`)
      .send(body as object)

  const addAndId = async (registration: Registration) =>
    ((await add(registration).expect(201)).body as Created).email_address_id

  const setScenario = (route: string, clientId: string) =>
    request(server)
      .put('/__fake/scenarios')
      .send({ route, client_id: clientId, fault: { status: 429, headers: { 'Retry-After': 600 } }, lifetime: 'once' })
      .expect(200)

  const expectUnauthorized = (res: request.Response) => {
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ message: 'Unauthorized' })
  }

  describe('add', () => {
    it('answers 201 with the trimmed address and an integer id, and the app can confirm with that id', async () => {
      const registration = await register(A)
      expect((await verifiedEmail(A)).verified_email).toBeUndefined()

      const res = await add(registration, { email_address: ` ${VELMA_ADDRESS} ` })
      expect(res.status).toBe(201)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(Object.keys(res.body as Created).sort()).toEqual(['email_address', 'email_address_id'])
      const body = res.body as Created
      expect(body.email_address).toBe(VELMA_ADDRESS)
      expect(Number.isInteger(body.email_address_id)).toBe(true)

      expect((await confirm(registration, body.email_address_id)).status).toBe(200)
    })

    it('answers a second add, the app\'s "send new code", with a different id, and only the new id confirms', async () => {
      const registration = await register(A)
      const first = await addAndId(registration)
      const second = await addAndId(registration)
      const third = await addAndId(registration)

      expect(new Set([first, second, third]).size).toBe(3)
      for (const stale of [first, second]) {
        const res = await confirm(registration, stale)
        expect(res.status).toBe(404)
        expect(res.text).toBe('')
      }
      expect((await confirm(registration, third)).status).toBe(200)
    })

    it('never reissues a confirmed id, and the confirmed id answers 404', async () => {
      const registration = await register(A)
      const confirmed = await addAndId(registration)
      await confirm(registration, confirmed).expect(200)

      expect(await addAndId(registration)).not.toBe(confirmed)
      expect((await confirm(registration, confirmed)).status).toBe(404)
    })
  })

  describe('confirm', () => {
    it('answers 200 with an empty body, then 404 on a repeat, and stores the address for the next device authorization', async () => {
      const registration = await register(A)
      const id = await addAndId(registration)

      const res = await confirm(registration, id)
      expect(res.status).toBe(200)
      expect(res.text).toBe('')

      const repeat = await confirm(registration, id)
      expect(repeat.status).toBe(404)
      expect(repeat.text).toBe('')

      expect((await verifiedEmail(A)).verified_email).toBe(VELMA_MASKED)
    })

    it("keeps the address on the confirming client's registration, for that identity only", async () => {
      const a = await register(A)
      await confirm(a, await addAndId(a)).expect(200)

      expect((await verifiedEmail(A)).verified_email).toBe(VELMA_MASKED)
      expect((await verifiedEmail(B)).verified_email).toBeUndefined()
      expect((await verifiedEmail(A, SHAGGY)).verified_email).toBeUndefined()
    })

    it('answers a wrong code with 404 and an empty body, stores nothing, and still accepts the right code', async () => {
      const registration = await register(A)
      const id = await addAndId(registration)

      const wrong = await confirm(registration, id, { verification_code: '000000' })
      expect(wrong.status).toBe(404)
      expect(wrong.text).toBe('')
      expect((await verifiedEmail(A)).verified_email).toBeUndefined()

      expect((await confirm(registration, id)).status).toBe(200)
      expect((await verifiedEmail(A)).verified_email).toBe(VELMA_MASKED)
    })

    it('compares the code as sent, so padding fails and leaves the verification pending', async () => {
      const registration = await register(A)
      const id = await addAndId(registration)

      expect((await confirm(registration, id, { verification_code: ' 123456 ' })).status).toBe(404)
      expect((await confirm(registration, id)).status).toBe(200)
    })

    it('answers 404 for a non-numeric id and for one nothing is pending under', async () => {
      const registration = await register(A)
      await addAndId(registration)

      expect((await confirm(registration, 'abc')).status).toBe(404)
      expect((await confirm(registration, 987654321)).status).toBe(404)
    })

    it('keeps two registrations of one client apart', async () => {
      const first = await register(A)
      const second = await register(A)
      const firstId = await addAndId(first)
      const secondId = await addAndId(second)

      const crossed = await confirm(second, firstId)
      expect(crossed.status).toBe(404)
      expect(crossed.text).toBe('')

      expect((await confirm(first, firstId)).status).toBe(200)
      expect((await confirm(second, secondId)).status).toBe(200)
    })
  })

  describe('validation', () => {
    it.each([{}, { email_address: '   ' }, { email_address: 5 }])('answers 400 for an add of %j', async (body) => {
      const res = await add(await register(A), body)
      expect(res.status).toBe(400)
      expect(res.text).toBe('email_address is required')
    })

    it('answers 400 for an add with no body at all', async () => {
      const registration = await register(A)
      const res = await request(server)
        .post(`${evidencePath}/v1/emails`)
        .set('Authorization', `Bearer ${registration.bearer}`)
      expect(res.status).toBe(400)
      expect(res.text).toBe('email_address is required')
    })

    it.each([{}, { verification_code: '' }, { verification_code: 123456 }])(
      'answers 400 for a confirm of %j',
      async (body) => {
        const registration = await register(A)
        const res = await confirm(registration, await addAndId(registration), body)
        expect(res.status).toBe(400)
        expect(res.text).toBe('verification_code is required')
      }
    )

    it.each(['12345', 'abcdef', '1234567'])('answers 400 for the code %s', async (code) => {
      const registration = await register(A)
      const res = await confirm(registration, await addAndId(registration), { verification_code: code })
      expect(res.status).toBe(400)
      expect(res.text).toBe('verification_code is invalid')
    })
  })

  describe('authentication', () => {
    it("answers 401 with no credentials, an opaque bearer, an unknown device code or another client's id", async () => {
      const registration = await register(A)
      const id = await addAndId(registration)
      const bearers: Record<string, string> = {
        opaque: 'not-a-jwt',
        unknownDeviceCode: await preVerificationJwt({ client_id: A, device_code: 'nope' }),
        otherClient: await preVerificationJwt({ client_id: B, device_code: registration.deviceCode }),
        noDeviceCode: await preVerificationJwt({ client_id: A }),
      }

      expectUnauthorized(await request(server).post(`${evidencePath}/v1/emails`).send({ email_address: VELMA_ADDRESS }))
      expectUnauthorized(
        await request(server).put(`${evidencePath}/v1/emails/${id}`).send({ verification_code: '123456' })
      )
      for (const bearer of Object.values(bearers)) {
        expectUnauthorized(await add({ ...registration, bearer }))
        expectUnauthorized(await confirm({ ...registration, bearer }, id))
      }
    })
  })

  describe('scenarios', () => {
    it('faults the add route for one client with a Retry-After, once, and leaves another client alone', async () => {
      const a = await register(A)
      const b = await register(B)
      await setScenario('evidence_email_create', A)

      expect((await add(b)).status).toBe(201)
      const faulted = await add(a)
      expect(faulted.status).toBe(429)
      expect(faulted.headers['retry-after']).toBe('600')
      expect((await add(a)).status).toBe(201)
    })

    it('faults the confirm route without consuming the verification', async () => {
      const a = await register(A)
      const b = await register(B)
      const aId = await addAndId(a)
      const bId = await addAndId(b)
      await setScenario('evidence_email_confirm', A)

      expect((await confirm(b, bId)).status).toBe(200)
      const faulted = await confirm(a, aId)
      expect(faulted.status).toBe(429)
      expect(faulted.headers['retry-after']).toBe('600')
      expect((await confirm(a, aId)).status).toBe(200)
    })

    it("attributes both routes to the bearer's client in the request log", async () => {
      const a = await register(A)
      const id = await addAndId(a)
      await confirm(a, id).expect(200)

      const log = (await request(server).get(`/__fake/requests?client_id=${A}`)).body as { requests: Entry[] }
      expect(
        log.requests
          .filter((entry) => entry.route.startsWith('evidence_'))
          .map((entry) => [entry.route, entry.status])
          .reverse()
      ).toEqual([
        ['evidence_email_create', 201],
        ['evidence_email_confirm', 200],
      ])
    })
  })

  describe('reset', () => {
    it("forgets the client's confirmed address on its reset and keeps another client's", async () => {
      const a = await register(A)
      const b = await register(B)
      await confirm(a, await addAndId(a)).expect(200)
      await confirm(b, await addAndId(b)).expect(200)

      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)

      expectUnauthorized(await add(a))
      expect((await verifiedEmail(A)).verified_email).toBeUndefined()
      expect((await verifiedEmail(B)).verified_email).toBe(VELMA_MASKED)
    })

    it('forgets the confirmed address on a full reset', async () => {
      const a = await register(A)
      await confirm(a, await addAndId(a)).expect(200)

      await request(server).post('/__fake/reset').expect(204)

      expect((await verifiedEmail(A)).verified_email).toBeUndefined()
    })
  })

  describe('the rest of /evidence', () => {
    it('still answers 404 not_implemented', async () => {
      const res = await request(server).get(`${evidencePath}/v1/unknown`)
      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: 'not_implemented' })
    })
  })
})
