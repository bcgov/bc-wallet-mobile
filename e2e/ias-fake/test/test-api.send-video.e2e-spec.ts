import { createPrivateKey, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import {
  DeviceCodeRecord,
  DeviceCodeStatus,
  DeviceCodeStore,
  VerificationRecord,
} from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'
import { requestValidator, responseProperties, responseValidator } from './test-api/openapi.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DECISION_SPEC_PATH = '/verifications/{usercode}/decision'
const A = 'client-a'
const B = 'client-b'
const PERSON = { csn: 'C42606379', birthdate: '1998-11-14' }
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const CONFLICT = { message: 'Conflict' }
const UPLOADS_INVALID = { message: 'upload_uris is invalid' }
const INTERNAL_ERROR = { message: 'Internal Server Error' }
const COUNTER_REFUSAL = 'Counter said no'
const COMMENTS = { userMessage: 'Photo unclear', internalComment: 'Blurry' }

type Discovery = {
  issuer: string
  evidence_endpoint: string
  device_authorization_endpoint: string
  token_endpoint: string
}
type Registration = { deviceCode: string; userCode: string; clientId: string; bearer: string }
type Created = { id: string; sha256: string }
type StatusBody = { id: string; status: string; status_message?: string; avg_turnaround_time_message?: string }
type TokenBody = { access_token: string; refresh_token: string; id_token: string }
type TokenError = { error: string; error_description?: string }

const form = (pairs: [string, string][]) => pairs.map(([key, value]) => `${key}=${value}`).join('&')

describe('SEND_VIDEO decision (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>
  let discovery: Discovery
  let evidencePath: string
  let devicecodePath: string

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
    discovery = (await request(server).get(DISCOVERY)).body as Discovery
    evidencePath = new URL(discovery.evidence_endpoint).pathname
    devicecodePath = new URL(discovery.device_authorization_endpoint).pathname
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  const register = async (clientId: string): Promise<Registration> => {
    app.get(ClientStore).save({
      clientId,
      registrationAccessToken: `rat-${clientId}`,
      metadata: {},
      jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'device-key-a')] },
      createdAt: new Date('2020-01-02T03:04:05.000Z'),
    })
    const res = await request(server)
      .post(devicecodePath)
      .type('form')
      .send({ client_id: clientId, card_serial_number: PERSON.csn, birth_date: PERSON.birthdate })
      .expect(200)
    const { device_code: deviceCode, user_code: userCode } = res.body as { device_code: string; user_code: string }
    const bearer = await new SignJWT({ client_id: clientId, device_code: deviceCode })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(privateKey)
    return { deviceCode, userCode, clientId, bearer }
  }

  const stored = (registration: Registration) =>
    app.get(DeviceCodeStore).get(registration.deviceCode) as DeviceCodeRecord
  const entries = (registration: Registration) => stored(registration).verifications as VerificationRecord[]
  const snapshot = (registration: Registration) => structuredClone(stored(registration))

  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, registration: Registration) =>
    request(server)[method](`${evidencePath}${path}`).set('Authorization', `Bearer ${registration.bearer}`)

  const create = async (registration: Registration) =>
    (
      await call('post', '/v1/verifications', registration)
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('null')
        .expect(201)
    ).body as Created

  const submit = (registration: Registration, id: string, body: unknown) =>
    call('put', `/v1/verifications/${id}`, registration).send(body as object)

  const createAndSubmit = async (registration: Registration, uri = 'https://example.test/u/1') => {
    const created = await create(registration)
    await submit(registration, created.id, { upload_uris: [uri], sha256: created.sha256 }).expect(200)
    return created
  }

  const statusOf = (registration: Registration, id: string) => call('get', `/v1/verifications/${id}`, registration)

  const decide = (registration: Registration, body: Record<string, unknown>) =>
    request(server).post(`/test/idv/v1/verifications/${registration.userCode}/decision`).send(body)
  const sendVideo = (registration: Registration, decision: 'APPROVE' | 'DECLINE', message = COMMENTS) =>
    decide(registration, { channel: 'SEND_VIDEO', decision, ...(decision === 'DECLINE' ? message : {}) })
  const atCounter = (registration: Registration, decision: 'APPROVE' | 'DECLINE') =>
    decide(registration, {
      channel: 'COUNTER',
      decision,
      ...(decision === 'DECLINE' ? { userMessage: COUNTER_REFUSAL, internalComment: 'Counter' } : {}),
    })

  const assertion = (clientId: string, code?: string) =>
    new SignJWT(code === undefined ? {} : { code })
      .setProtectedHeader({ alg: 'RS512' })
      .setIssuer(clientId)
      .setSubject(clientId)
      .setAudience(discovery.issuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .setJti(randomUUID())
      .sign(privateKey)

  const token = (body: string) =>
    request(server).post(new URL(discovery.token_endpoint).pathname).type('form').send(body)

  const redeem = async (registration: Registration) =>
    token(
      form([
        ['grant_type', DEVICE_CODE_GRANT],
        ['device_code', registration.deviceCode],
        ['code', registration.userCode],
        ['client_id', registration.clientId],
        ['client_assertion_type', ASSERTION_TYPE],
        ['client_assertion', await assertion(registration.clientId, registration.userCode)],
      ])
    )

  const refresh = async (registration: Registration, refreshToken: string) =>
    token(
      form([
        ['grant_type', 'refresh_token'],
        ['client_id', registration.clientId],
        ['client_assertion_type', ASSERTION_TYPE],
        ['client_assertion', await assertion(registration.clientId)],
        ['refresh_token', refreshToken],
      ])
    )

  const complete = async (registration: Registration) => {
    const exchanged = await redeem(registration)
    expect(exchanged.status).toBe(200)
    const refreshed = await refresh(registration, (exchanged.body as TokenBody).refresh_token)
    expect(refreshed.status).toBe(200)
    expect(stored(registration).status).toBe(DeviceCodeStatus.Completed)
  }

  const expectIssued = async (registration: Registration) => {
    const res = await redeem(registration)
    expect(res.status).toBe(200)
    const body = res.body as TokenBody
    expect(typeof body.access_token).toBe('string')
    expect(typeof body.refresh_token).toBe('string')
    expect(typeof body.id_token).toBe('string')
  }

  const expectPending = async (registration: Registration) => {
    const res = await redeem(registration)
    expect(res.status).toBe(400)
    expect((res.body as TokenError).error).toBe('authorization_pending')
  }

  const expectEmpty = (res: request.Response, status: number) => {
    expect(res.status).toBe(status)
    expect(res.text).toBe('')
  }

  describe('a decision on a pending submission', () => {
    it('approves: the status reads verified and the token endpoint issues tokens', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)
      await expectPending(registration)

      const res = await sendVideo(registration, 'APPROVE')
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ status: 'VERIFIED' })

      const status = await statusOf(registration, created.id)
      expect(status.status).toBe(200)
      expect(status.body).toEqual({ id: created.id, status: 'verified' })
      await expectIssued(registration)
    })

    it('declines: the status reads cancelled with the message and the device code stays pending', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)

      const res = await sendVideo(registration, 'DECLINE')
      expect(res.status).toBe(200)
      expect(res.body).toEqual({ status: 'DECLINED' })

      const status = await statusOf(registration, created.id)
      expect(status.status).toBe(200)
      expect(status.body).toEqual({ id: created.id, status: 'cancelled', status_message: 'Photo unclear' })
      expect(stored(registration).status).toBe(DeviceCodeStatus.Pending)
      expect(stored(registration)).not.toHaveProperty('userMessage')
      await expectPending(registration)
    })

    it.each([
      ['an approval', { channel: 'SEND_VIDEO', decision: 'APPROVE' }, { status: 'VERIFIED' }],
      ['a decline', { channel: 'SEND_VIDEO', decision: 'DECLINE', ...COMMENTS }, { status: 'DECLINED' }],
    ])('takes %s as the COUNTER contract defines it', async (_name, body, answer) => {
      expect(requestValidator(DECISION_SPEC_PATH)(body)).toBe(true)
      const registration = await register(A)
      await createAndSubmit(registration)

      const res = await decide(registration, body)
      expect(res.status).toBe(200)
      expect(res.body).toEqual(answer)
      expect(responseValidator(DECISION_SPEC_PATH)(res.body)).toBe(true)
      expect(Object.keys(res.body as object).sort()).toEqual(responseProperties(DECISION_SPEC_PATH).sort())
    })

    it('resolves a lower-case, dashed usercode to the same registration', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)
      const formatted = `${registration.userCode.slice(0, 4)}-${registration.userCode.slice(4)}`.toLowerCase()

      await request(server)
        .post(`/test/idv/v1/verifications/${formatted}/decision`)
        .send({ channel: 'SEND_VIDEO', decision: 'APPROVE' })
        .expect(200)
      expect((await statusOf(registration, created.id)).body).toEqual({ id: created.id, status: 'verified' })
    })
  })

  describe('the device code before the decision', () => {
    const start = {
      pending: () => Promise.resolve(),
      approved: async (registration: Registration) => {
        await atCounter(registration, 'APPROVE').expect(200)
      },
      denied: async (registration: Registration) => {
        await atCounter(registration, 'DECLINE').expect(200)
      },
    }

    it.each(['pending', 'approved', 'denied'] as const)('approves from a %s device code', async (from) => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)
      await start[from](registration)

      expect((await sendVideo(registration, 'APPROVE').expect(200)).body).toEqual({ status: 'VERIFIED' })

      expect(stored(registration).status).toBe(DeviceCodeStatus.Approved)
      expect(stored(registration)).not.toHaveProperty('userMessage')
      expect((await statusOf(registration, created.id)).body).toEqual({ id: created.id, status: 'verified' })
      await expectIssued(registration)
    })

    it.each([
      ['pending', DeviceCodeStatus.Pending, undefined],
      ['approved', DeviceCodeStatus.Approved, undefined],
      ['denied', DeviceCodeStatus.Denied, COUNTER_REFUSAL],
    ] as const)(
      'declines from a %s device code and leaves it as it was',
      async (from, deviceCodeStatus, userMessage) => {
        const registration = await register(A)
        const created = await createAndSubmit(registration)
        await start[from](registration)

        expect((await sendVideo(registration, 'DECLINE').expect(200)).body).toEqual({ status: 'DECLINED' })

        expect(stored(registration).status).toBe(deviceCodeStatus)
        expect(stored(registration).userMessage).toBe(userMessage)
        expect((await statusOf(registration, created.id)).body).toEqual({
          id: created.id,
          status: 'cancelled',
          status_message: 'Photo unclear',
        })

        const res = await redeem(registration)
        if (from === 'pending') {
          expect(res.status).toBe(400)
          expect((res.body as TokenError).error).toBe('authorization_pending')
        } else if (from === 'approved') {
          expect(res.status).toBe(200)
        } else {
          expect(res.status).toBe(400)
          expect(res.body).toMatchObject({ error: 'invalid_grant', error_description: COUNTER_REFUSAL })
        }
      }
    )
  })

  describe('a registration that cannot be decided', () => {
    it('answers 400 with an empty body once the device code is completed, and writes nothing', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)
      await atCounter(registration, 'APPROVE').expect(200)
      await complete(registration)
      const before = snapshot(registration)

      expectEmpty(await sendVideo(registration, 'APPROVE'), 400)
      expectEmpty(await sendVideo(registration, 'DECLINE'), 400)
      expect(stored(registration)).toEqual(before)
      expect((await statusOf(registration, created.id)).body).toMatchObject({ status: 'pending' })
    })

    it('answers 400 for a repeated approval once the device code is completed', async () => {
      const registration = await register(A)
      await createAndSubmit(registration)
      await sendVideo(registration, 'APPROVE').expect(200)
      await complete(registration)
      const before = snapshot(registration)

      expectEmpty(await sendVideo(registration, 'APPROVE'), 400)
      expect(stored(registration)).toEqual(before)
    })

    it('answers 400 with an empty body when nothing was submitted', async () => {
      const registration = await register(A)
      await create(registration)
      const before = snapshot(registration)

      expectEmpty(await sendVideo(registration, 'APPROVE'), 400)
      expectEmpty(await sendVideo(registration, 'DECLINE'), 400)
      expect(stored(registration)).toEqual(before)
    })

    it('answers 400 for both decisions when the latest submission was cancelled by the user', async () => {
      const registration = await register(A)
      const older = await createAndSubmit(registration, 'https://example.test/u/older')
      const latest = await createAndSubmit(registration, 'https://example.test/u/latest')
      await call('delete', `/v1/verifications/${latest.id}`, registration).expect(204)
      const before = snapshot(registration)

      expectEmpty(await sendVideo(registration, 'APPROVE'), 400)
      expectEmpty(await sendVideo(registration, 'DECLINE'), 400)
      expect(stored(registration)).toEqual(before)
      expect((await statusOf(registration, older.id)).body).toMatchObject({ id: older.id, status: 'pending' })
    })
  })

  describe('the latest submission and retries', () => {
    it('decides only the latest, answers a repeat with the same 200 and refuses the opposite', async () => {
      const registration = await register(A)
      const first = await createAndSubmit(registration, 'https://example.test/u/1')
      const second = await createAndSubmit(registration, 'https://example.test/u/2')

      const approved = await sendVideo(registration, 'APPROVE')
      expect(approved.body).toEqual({ status: 'VERIFIED' })
      expect((await statusOf(registration, second.id)).body).toEqual({ id: second.id, status: 'verified' })
      expect((await statusOf(registration, first.id)).body).toMatchObject({ id: first.id, status: 'pending' })
      const decided = snapshot(registration)

      const again = await sendVideo(registration, 'APPROVE')
      expect(again.status).toBe(200)
      expect(again.body).toEqual({ status: 'VERIFIED' })
      expect(stored(registration)).toEqual(decided)

      expectEmpty(await sendVideo(registration, 'DECLINE'), 400)
      expect(stored(registration)).toEqual(decided)
      expect(entries(registration)[0].status).toBe('pending')
    })

    it('keeps the first status_message when a decline is repeated with another message', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)

      await sendVideo(registration, 'DECLINE').expect(200)
      const repeat = await sendVideo(registration, 'DECLINE', { userMessage: 'Other', internalComment: 'Again' })
      expect(repeat.status).toBe(200)
      expect(repeat.body).toEqual({ status: 'DECLINED' })
      expect((await statusOf(registration, created.id)).body).toEqual({
        id: created.id,
        status: 'cancelled',
        status_message: 'Photo unclear',
      })
      expectEmpty(await sendVideo(registration, 'APPROVE'), 400)
    })

    it('applies a retried decline to a newer submission, not the one it first decided', async () => {
      const registration = await register(A)
      const first = await createAndSubmit(registration, 'https://example.test/u/1')
      await sendVideo(registration, 'DECLINE').expect(200)
      const second = await createAndSubmit(registration, 'https://example.test/u/2')

      await sendVideo(registration, 'DECLINE').expect(200)

      expect((await statusOf(registration, second.id)).body).toEqual({
        id: second.id,
        status: 'cancelled',
        status_message: 'Photo unclear',
      })
      expect((await statusOf(registration, first.id)).body).toMatchObject({ id: first.id, status: 'cancelled' })
    })

    it('decides a new submission after a decline', async () => {
      const registration = await register(A)
      const declined = await createAndSubmit(registration, 'https://example.test/u/1')
      await sendVideo(registration, 'DECLINE').expect(200)

      const next = await createAndSubmit(registration, 'https://example.test/u/2')
      expect((await statusOf(registration, next.id)).body).toMatchObject({ id: next.id, status: 'pending' })

      await sendVideo(registration, 'APPROVE').expect(200)
      expect((await statusOf(registration, next.id)).body).toEqual({ id: next.id, status: 'verified' })
      expect((await statusOf(registration, declined.id)).body).toMatchObject({ status: 'cancelled' })
      await expectIssued(registration)
    })

    it('does not re-approve the device code when an approval is retried after a counter decline', async () => {
      const registration = await register(A)
      await createAndSubmit(registration)
      await sendVideo(registration, 'APPROVE').expect(200)
      await atCounter(registration, 'DECLINE').expect(200)
      const before = snapshot(registration)

      const retry = await sendVideo(registration, 'APPROVE')
      expect(retry.status).toBe(200)
      expect(retry.body).toEqual({ status: 'VERIFIED' })
      expect(stored(registration)).toEqual(before)
      expect(stored(registration).status).toBe(DeviceCodeStatus.Denied)
    })
  })

  describe('a decided id on the verification routes', () => {
    const ORIGINAL_URIS = ['https://example.test/u/photo', 'https://example.test/u/video']

    const decided = async (outcome: 'verified' | 'cancelled') => {
      const registration = await register(A)
      const created = await create(registration)
      const original = { upload_uris: ORIGINAL_URIS, sha256: created.sha256 }
      await submit(registration, created.id, original).expect(200)
      await sendVideo(registration, outcome === 'verified' ? 'APPROVE' : 'DECLINE').expect(200)
      return { registration, created, original }
    }

    it.each([
      ['verified', { status: 'verified' }],
      ['cancelled', { status: 'cancelled', status_message: 'Photo unclear' }],
    ] as const)('answers PUT and DELETE of a %s id, and stores nothing', async (outcome, body) => {
      const { registration, created, original } = await decided(outcome)
      const before = snapshot(registration)
      const expectedStatus = { id: created.id, ...body }

      const tooFew = await submit(registration, created.id, { upload_uris: [] })
      expect(tooFew.status).toBe(400)
      expect(tooFew.body).toEqual(UPLOADS_INVALID)

      const replayed = await submit(registration, created.id, original)
      expect(replayed.status).toBe(500)
      expect(replayed.body).toEqual(INTERNAL_ERROR)
      expect((await statusOf(registration, created.id)).body).toEqual(expectedStatus)

      expectEmpty(await call('delete', `/v1/verifications/${created.id}`, registration), 404)
      expect((await statusOf(registration, created.id)).body).toEqual(expectedStatus)
      expect(stored(registration)).toEqual(before)
    })

    it('answers a missing list 400 and a one-URI list 500 for a decided id, and stores nothing', async () => {
      const { registration, created } = await decided('verified')
      const before = snapshot(registration)

      const missing = await submit(registration, created.id, {})
      expect(missing.status).toBe(400)
      expect(missing.body).toEqual(UPLOADS_INVALID)

      const sparse = await submit(registration, created.id, { upload_uris: ['https://example.test/u/photo'] })
      expect(sparse.status).toBe(500)
      expect(sparse.body).toEqual(INTERNAL_ERROR)
      expect(stored(registration)).toEqual(before)
    })

    it('answers the decided status without a turnaround message', async () => {
      const { registration, created } = await decided('verified')
      const body = (await statusOf(registration, created.id)).body as StatusBody
      expect(body).not.toHaveProperty('avg_turnaround_time_message')
    })

    it('closes the upload routes with 409 after an approval', async () => {
      const { registration } = await decided('verified')
      const res = await call('post', '/v1/photos', registration).send({})
      expect(res.status).toBe(409)
      expect(res.body).toEqual(CONFLICT)
    })
  })

  describe('a COUNTER decision', () => {
    it('leaves the submission pending', async () => {
      const registration = await register(A)
      const created = await createAndSubmit(registration)

      await atCounter(registration, 'DECLINE').expect(200)
      expect((await statusOf(registration, created.id)).body).toMatchObject({ id: created.id, status: 'pending' })
      await atCounter(registration, 'APPROVE').expect(200)
      expect((await statusOf(registration, created.id)).body).toMatchObject({ id: created.id, status: 'pending' })
      expect(entries(registration).map(({ status }) => status)).toEqual(['pending'])
    })
  })

  describe('isolation', () => {
    it('leaves another client and another device code of the same client alone', async () => {
      const a = await register(A)
      const b = await register(B)
      const sibling = await register(A)
      const aCreated = await createAndSubmit(a)
      const bCreated = await createAndSubmit(b)
      const siblingCreated = await createAndSubmit(sibling)

      await sendVideo(a, 'APPROVE').expect(200)

      expect((await statusOf(a, aCreated.id)).body).toEqual({ id: aCreated.id, status: 'verified' })
      expect((await statusOf(b, bCreated.id)).body).toMatchObject({ status: 'pending' })
      expect((await statusOf(sibling, siblingCreated.id)).body).toMatchObject({ status: 'pending' })
      expect(stored(b).status).toBe(DeviceCodeStatus.Pending)
      expect(stored(sibling).status).toBe(DeviceCodeStatus.Pending)
    })
  })
})
