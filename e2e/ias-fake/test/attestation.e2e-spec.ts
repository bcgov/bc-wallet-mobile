import { createPrivateKey, type KeyObject, randomUUID } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import type { JSONWebKeySet } from 'jose'
import { decodeProtectedHeader, SignJWT, UnsecuredJWT } from 'jose'
import request from 'supertest'

import { DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { TokenStore } from '../src/common/store/token.store.js'
import { AppConfig } from '../src/config/app-config.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { type Client, Driver, enroll, PERSONAS } from './drift/journey.js'
import { encryptedClaims, signedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const ATTESTATIONS = '/device/attestations'
const JWT_BEARER = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const APP_SCOPE = 'openid profile email address offline_access'
const OVERRIDE_BASE = 'https://ias.example.test'
const ERROR_429_TITLE = '429 - Too Many Requests'

const keyA = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const keyB = createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' })

type Discovery = { issuer: string; jwks_uri: string; account_devices_endpoint: string }
type Entry = { method: string; route: string; path: string; status: number | null; scenario: string | null }
type TokenBody = { access_token: string; id_token: string; refresh_token: string; error?: string }
type Issued = { attestation: string; jti: string; url: string; expires_in: number }
type Recipient = { clientId: string; deviceCode: string; userCode: string }
type FormFields = Record<string, string | undefined>

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
const segment = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
const nowSeconds = () => Math.floor(Date.now() / 1000)
const f503 = { status: 503, body: { error: 'temporarily_unavailable' } }

/** A refusal leaves nothing behind: an empty body. */
const expectEmpty = (res: request.Response, status: number) => {
  expect(res.status).toBe(status)
  expect(res.text).toBe('')
}

describe('attestation (e2e)', () => {
  let app: NestExpressApplication
  let overrideApp: NestExpressApplication
  let driver: Driver
  let discovery: Discovery
  let published: JSONWebKeySet
  let old: Client

  const http = (target = app) => request(target.getHttpServer())

  const logOf = async (client: { clientId: string }): Promise<Entry[]> =>
    (
      (await http().get('/__fake/requests').query({ client_id: client.clientId }).expect(200)).body as {
        requests: Entry[]
      }
    ).requests

  const setScenario = (body: Record<string, unknown>) => http().put('/__fake/scenarios').send(body).expect(200)

  const registerClient = async (target = app): Promise<string> => {
    const res = await http(target)
      .post('/device/register')
      .send({
        client_name: 'Transfer new',
        redirect_uris: ['http://localhost:8080/'],
        grant_types: ['authorization_code'],
        token_endpoint_auth_method: 'private_key_jwt',
        jwks: { keys: [androidShapedJwk(DEVICE_KEY_B, 'transfer-new')] },
        device_info: new UnsecuredJWT({ attestation: 'transfer' }).encode(),
        application_type: 'native',
      })
      .expect(201)
    return (res.body as { client_id: string }).client_id
  }

  const registerRecipient = async (): Promise<Recipient> => startTransfer(await registerClient())

  // The app sends exactly these three fields for the transfer form.
  const startTransfer = async (clientId: string): Promise<Recipient> => {
    const res = await http()
      .post('/device/devicecode')
      .type('form')
      .send({ response_type: 'device_code', client_id: clientId, scope: APP_SCOPE })
      .expect(200)
    const body = res.body as { device_code: string; user_code: string }
    return { clientId, deviceCode: body.device_code, userCode: body.user_code }
  }

  /** The app's claims (useAccountTransferQRCodeStrategy.ts), signed with the new device's key. */
  const assertionFor = (clientId: string): Promise<string> =>
    new SignJWT({
      iss: clientId,
      sub: clientId,
      aud: discovery.issuer,
      iat: nowSeconds(),
      exp: nowSeconds() + 60,
      jti: randomUUID(),
    })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(keyB)

  /** The old device's QR JWT: the claims of TransferQRDisplayScreen.tsx, signed with its device key. `undefined` drops a claim. */
  const attestationFor = (device: Client, claims: Record<string, unknown> = {}): Promise<string> => {
    const iat = nowSeconds()
    return new SignJWT({
      aud: discovery.issuer,
      iss: device.clientId,
      sub: device.clientId,
      iat,
      exp: iat + 60,
      jti: randomUUID(),
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(keyA)
  }

  const attest = async (recipient: Recipient, attestation: string, fields: FormFields = {}) => {
    const form: FormFields = {
      client_id: recipient.clientId,
      device_code: recipient.deviceCode,
      attestation,
      client_assertion_type: JWT_BEARER,
      client_assertion: await assertionFor(recipient.clientId),
      ...fields,
    }
    const sent = Object.fromEntries(Object.entries(form).filter(([, value]) => value !== undefined))
    return http().post(ATTESTATIONS).type('form').send(sent)
  }

  const poll = (token: string, jti: string) => http().get(`${ATTESTATIONS}/${jti}`).set(bearer(token))

  /** The app's `deviceToken` body: no `code`. */
  const exchange = async (recipient: Recipient) =>
    http()
      .post('/device/token')
      .type('form')
      .send({
        device_code: recipient.deviceCode,
        client_id: recipient.clientId,
        client_assertion: await assertionFor(recipient.clientId),
        client_assertion_type: JWT_BEARER,
        grant_type: DEVICE_CODE_GRANT,
      })

  const refresh = async (grant: { clientId: string; refreshToken: string }): Promise<TokenBody> =>
    (
      await http()
        .post('/device/token')
        .type('form')
        .send({ client_id: grant.clientId, grant_type: 'refresh_token', refresh_token: grant.refreshToken })
        .expect(200)
    ).body as TokenBody

  const devicesCount = async (tokens: TokenBody, key: KeyObject): Promise<unknown> =>
    (await encryptedClaims(tokens.id_token, key, published)).bcsc_devices_count

  const deviceRows = async (accessToken: string): Promise<string[]> => {
    const res = await http().get(new URL(discovery.account_devices_endpoint).pathname).set(bearer(accessToken))
    expect(res.status).toBe(200)
    return res.text.split('\n').filter((line) => line.startsWith('<li>'))
  }

  const statusOf = (recipient: Recipient) => app.get(DeviceCodeStore).get(recipient.deviceCode)?.status

  const expectPending = (recipient: Recipient) => expect(statusOf(recipient)).toBe(DeviceCodeStatus.Pending)

  /** A fresh QR and a recipient who has not posted it yet. */
  const unusedTransfer = async (claims: Record<string, unknown> = {}) => {
    const recipient = await registerRecipient()
    const attestation = await attestationFor(old, claims)
    return { recipient, attestation }
  }

  const jtiFrom = (attestation: string): string =>
    (JSON.parse(Buffer.from(attestation.split('.')[1], 'base64url').toString()) as { jti: string }).jti

  beforeAll(async () => {
    app = await createTestApp({
      customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({})),
    })
    overrideApp = await createTestApp({
      customize: (builder) =>
        builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({ PUBLIC_BASE_URL: OVERRIDE_BASE })),
    })
    discovery = (await http().get(DISCOVERY)).body as Discovery
    published = (await http().get(new URL(discovery.jwks_uri).pathname)).body as JSONWebKeySet
    driver = await Driver.create(app)
  })

  afterAll(async () => {
    await app.close()
    await overrideApp.close()
  })

  beforeEach(async () => {
    for (const target of [app, overrideApp]) await http(target).post('/__fake/reset').expect(204)
    old = await enroll(driver, PERSONAS[0], 'transferer')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('start transfer', () => {
    it('answers the app’s exact request with the fields registerDevice reads, and that code’s exchange waits', async () => {
      const clientId = await registerClient()
      const res = await http()
        .post('/device/devicecode')
        .type('form')
        .send({ response_type: 'device_code', client_id: clientId, scope: APP_SCOPE })
      expect(res.status).toBe(200)
      const body = res.body as Record<string, unknown>
      expect(typeof body.device_code).toBe('string')
      expect(typeof body.user_code).toBe('string')
      expect(typeof body.expires_in).toBe('number')
      expect(body.verification_options).toBe('self')
      for (const absent of ['verified_email', 'process', 'evidence_upload_uri']) expect(body).not.toHaveProperty(absent)

      const recipient = { clientId, deviceCode: body.device_code as string, userCode: body.user_code as string }
      expectPending(recipient)
      const waiting = await exchange(recipient)
      expect(waiting.status).toBe(400)
      expect((waiting.body as { error: string }).error).toBe('authorization_pending')
    })
  })

  describe('the full sequence', () => {
    it('is 404, 201, 200, 200 for the old device and exchanges for the old device’s identity', async () => {
      const recipient = await registerRecipient()
      const attestation = await attestationFor(old)
      const jti = jtiFrom(attestation)

      expectEmpty(await poll(old.accessToken, jti), 404)
      expectEmpty(await attest(recipient, attestation), 201)
      expectEmpty(await poll(old.accessToken, jti), 200)
      expectEmpty(await poll(old.accessToken, jti), 200)

      const res = await exchange(recipient)
      expect(res.status).toBe(200)
      const tokens = res.body as TokenBody
      const idToken = await encryptedClaims(tokens.id_token, keyB, published)
      expect(idToken).toMatchObject({ sub: recipient.clientId, given_name: 'Shaggy', family_name: 'Rogers' })
      await expect(encryptedClaims(tokens.id_token, keyA, published)).rejects.toThrow()

      const userinfo = await http().get('/device/userinfo').set(bearer(tokens.access_token)).buffer(true)
      expect(userinfo.status).toBe(200)
      expect(await encryptedClaims(userinfo.text, keyB, published)).toMatchObject({
        sub: recipient.clientId,
        given_name: 'Shaggy',
        family_name: 'Rogers',
      })
      await expect(encryptedClaims(userinfo.text, keyA, published)).rejects.toThrow()
    })

    it('answers an exchange that failed once with the same device code, and refuses the QR again', async () => {
      const { recipient, attestation } = await unusedTransfer()
      expectEmpty(await attest(recipient, attestation), 201)
      await setScenario({ route: 'token', client_id: recipient.clientId, fault: f503, lifetime: 'once' })

      expect((await exchange(recipient)).status).toBe(503)
      expect((await exchange(recipient)).status).toBe(200)
      // A fresh Pending code on the same client, so only the used-QR rule can refuse the replay.
      const rescan = await startTransfer(recipient.clientId)
      expectEmpty(await attest(rescan, attestation), 400)
      expectPending(rescan)
    })
  })

  describe('reuse', () => {
    it('refuses the same QR from a second new device and leaves its code pending', async () => {
      const { recipient: first, attestation } = await unusedTransfer()
      const second = await registerRecipient()
      expectEmpty(await attest(first, attestation), 201)

      expectEmpty(await attest(second, attestation), 400)
      expectPending(second)
      expect(((await exchange(second)).body as { error: string }).error).toBe('authorization_pending')
    })

    it('refuses the same device replaying the QR against a fresh pending code', async () => {
      const { recipient, attestation } = await unusedTransfer()
      expectEmpty(await attest(recipient, attestation), 201)
      const rescan = await startTransfer(recipient.clientId)
      expectEmpty(await attest(rescan, attestation), 400)
      expectPending(rescan)
    })

    it('refuses the same device replaying its own POST against the approved code', async () => {
      const { recipient, attestation } = await unusedTransfer()
      expectEmpty(await attest(recipient, attestation), 201)
      expectEmpty(await attest(recipient, attestation), 400)
    })

    it('accepts a second QR with a new jti from the same old device', async () => {
      const first = await unusedTransfer()
      const second = await unusedTransfer()
      expectEmpty(await attest(first.recipient, first.attestation), 201)
      expectEmpty(await attest(second.recipient, second.attestation), 201)
    })

    it('lets exactly one of two recipients win the same QR', async () => {
      const { recipient: a, attestation } = await unusedTransfer()
      const b = await registerRecipient()

      const results = await Promise.all([attest(a, attestation), attest(b, attestation)])
      expect(results.map((res) => res.status).sort()).toEqual([201, 400])
      const [winner, loser] = results[0].status === 201 ? [a, b] : [b, a]
      expect((await exchange(winner)).status).toBe(200)
      expectPending(loser)
      expect(((await exchange(loser)).body as { error: string }).error).toBe('authorization_pending')
    })

    it('keys a used QR by its approver: one jti from two old devices is two transfers', async () => {
      const second = await enroll(driver, PERSONAS[1], 'transferer-two')
      const jti = randomUUID()
      const first = await unusedTransfer({ jti })
      const other = await registerRecipient()
      const otherAttestation = await attestationFor(second, { jti })

      expectEmpty(await attest(first.recipient, first.attestation), 201)
      expectEmpty(await attest(other, otherAttestation), 201)
      expectEmpty(await poll(old.accessToken, jti), 200)
      expectEmpty(await poll(second.accessToken, jti), 200)
    })
  })

  describe('expiry', () => {
    it('refuses an exp in the past', async () => {
      const { recipient, attestation } = await unusedTransfer({ exp: nowSeconds() - 120 })
      expectEmpty(await attest(recipient, attestation), 400)
      expectPending(recipient)
    })

    // Only Date is faked: the HTTP stack still needs its timers.
    it('accepts an attestation up to exp plus the 60 second skew, and refuses it after', async () => {
      const exp = nowSeconds() + 60
      const [early, exact, late] = await Promise.all([
        unusedTransfer({ exp }),
        unusedTransfer({ exp }),
        unusedTransfer({ exp }),
      ])
      const limit = (exp + 60) * 1000

      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(limit - 1)
      expectEmpty(await attest(early.recipient, early.attestation), 201)
      vi.setSystemTime(limit)
      expectEmpty(await attest(exact.recipient, exact.attestation), 201)
      vi.setSystemTime(limit + 1)
      expectEmpty(await attest(late.recipient, late.attestation), 400)
      expectPending(late.recipient)
    })

    it('refuses an expired device code', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const store = app.get(DeviceCodeStore)
      store.save({ ...store.get(recipient.deviceCode)!, expiresAt: new Date(Date.now() - 1000) })
      expectEmpty(await attest(recipient, attestation), 400)
    })

    it('answers 401 invalid_token from the old device’s bearer expiry, one millisecond after it answers 404', async () => {
      const expiresAt = app.get(TokenStore).getAccessToken(old.accessToken)!.expiresAt.getTime()
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(expiresAt - 1)
      expectEmpty(await poll(old.accessToken, randomUUID()), 404)
      vi.setSystemTime(expiresAt)
      const res = await poll(old.accessToken, randomUUID())
      expect(res.status).toBe(401)
      expect((res.body as { error: string }).error).toBe('invalid_token')
      expect(res.headers['www-authenticate']).toContain('invalid_token')
    })
  })

  describe('structure', () => {
    const segmentsOf = (claims: Record<string, unknown>, header: unknown = { alg: 'RS512' }) =>
      `${segment(header)}.${segment(claims)}.c2ln`
    const claims = () => ({
      aud: discovery.issuer,
      iss: old.clientId,
      sub: old.clientId,
      exp: nowSeconds() + 60,
      jti: randomUUID(),
    })

    const expectRefused = async (attestation: string, fields: FormFields = {}) => {
      const recipient = await registerRecipient()
      const jti = jtiOfUnsafe(attestation)
      expectEmpty(await attest(recipient, attestation, fields), 400)
      expectPending(recipient)
      if (jti !== undefined) expectEmpty(await poll(old.accessToken, jti), 404)
    }

    const jtiOfUnsafe = (attestation: string): string | undefined => {
      try {
        const { jti } = JSON.parse(Buffer.from(attestation.split('.')[1] ?? '', 'base64url').toString()) as {
          jti?: unknown
        }
        return typeof jti === 'string' && jti !== '' ? jti : undefined
      } catch {
        return undefined
      }
    }

    it.each(['client_id', 'device_code', 'attestation', 'client_assertion_type', 'client_assertion'])(
      'refuses a form with %s missing, and with it empty',
      async (field) => {
        const recipient = await registerRecipient()
        const attestation = await attestationFor(old)
        expectEmpty(await attest(recipient, attestation, { [field]: undefined }), 400)
        expectEmpty(await attest(recipient, attestation, { [field]: '' }), 400)
        expectPending(recipient)
      }
    )

    it('refuses an attestation that is not a JWT', async () => {
      await expectRefused('not-a-jwt')
    })

    it('refuses a malformed protected header', async () => {
      await expectRefused(`!!.${segment(claims())}.c2ln`)
    })

    it('refuses alg none', async () => {
      await expectRefused(new UnsecuredJWT(claims()).encode())
    })

    it.each(['aud', 'sub', 'iss', 'exp', 'jti'])('refuses an attestation with no %s', async (claim) => {
      await expectRefused(await attestationFor(old, { [claim]: undefined }))
    })

    it.each([
      ['exp as a string', { exp: String(nowSeconds() + 60) }],
      ['an empty jti', { jti: '' }],
      ['a numeric jti', { jti: 7 }],
      ['an empty sub', { sub: '' }],
      ['an empty aud', { aud: '' }],
      ['an empty aud array', { aud: [] }],
      ['a numeric aud', { aud: 5 }],
    ])('refuses %s', async (_name, overrides) => {
      await expectRefused(await attestationFor(old, overrides))
    })

    it('refuses an exp that is not finite', async () => {
      const body = JSON.stringify(claims()).replace(/"exp":\d+/, '"exp":1e999')
      expect((JSON.parse(body) as { exp: number }).exp).toBe(Infinity)
      await expectRefused(`${segment({ alg: 'RS512' })}.${Buffer.from(body).toString('base64url')}.c2ln`)
    })

    it('accepts an aud that is an array of strings', async () => {
      const recipient = await registerRecipient()
      expectEmpty(await attest(recipient, await attestationFor(old, { aud: [discovery.issuer, 'other'] })), 201)
    })

    it('does not compare aud with the issuer, or read the signature', async () => {
      const recipient = await registerRecipient()
      expectEmpty(await attest(recipient, segmentsOf({ ...claims(), aud: 'http://10.0.2.2:3000/device/' })), 201)
    })
  })

  describe('registration and approver', () => {
    it('refuses an unknown device code, another client’s code and an approved code', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const other = await registerRecipient()
      expectEmpty(await attest(recipient, attestation, { device_code: randomUUID() }), 400)
      expectEmpty(await attest(recipient, attestation, { device_code: other.deviceCode }), 400)
      expectPending(other)

      expectEmpty(await attest(recipient, attestation), 201)
      expectEmpty(await attest(recipient, await attestationFor(old)), 400)
    })

    it('refuses an unknown sub, and a sub that was registered but never approved', async () => {
      const recipient = await registerRecipient()
      const ghost = { clientId: 'no-such-device' } as Client
      expectEmpty(await attest(recipient, await attestationFor(ghost)), 400)

      const unapproved = await registerRecipient()
      expectEmpty(await attest(recipient, await attestationFor({ clientId: unapproved.clientId } as Client)), 400)
      expectPending(recipient)
    })

    it('refuses a code issued to a client that never registered, then accepts the same QR for a registered one', async () => {
      const unregistered = await startTransfer('never-registered')
      const attestation = await attestationFor(old)
      const jti = jtiFrom(attestation)
      expectEmpty(await attest(unregistered, attestation), 400)
      expectPending(unregistered)
      expectEmpty(await poll(old.accessToken, jti), 404)

      const recipient = await registerRecipient()
      expectEmpty(await attest(recipient, attestation), 201)
    })

    it('links a card-form code to the old device’s identity, not the card’s', async () => {
      const recipient = await registerRecipient()
      const velma = PERSONAS[1]
      const card = await http()
        .post('/device/devicecode')
        .type('form')
        .send({
          response_type: 'device_code',
          client_id: recipient.clientId,
          card_serial_number: velma.csn,
          birth_date: velma.birthDate,
        })
        .expect(200)
      const cardCode = (card.body as { device_code: string }).device_code

      const attestation = await attestationFor(old)
      expectEmpty(await attest({ ...recipient, deviceCode: cardCode }, attestation), 201)
      const res = await exchange({ ...recipient, deviceCode: cardCode })
      expect(await encryptedClaims((res.body as TokenBody).id_token, keyB, published)).toMatchObject({
        given_name: 'Shaggy',
      })
    })
  })

  describe('device ownership', () => {
    const NEW_DEVICE = 'Transfer new'

    // Each device once, and only the caller's own row marked.
    const expectDevicePage = (rows: string[], caller: string) => {
      const named = (name: string) => rows.filter((row) => row.includes(name))
      expect(named(NEW_DEVICE)).toHaveLength(1)
      expect(named('transferer')).toHaveLength(1)
      expect(named('(this device)')).toEqual(named(caller))
    }

    it('lists the new device on the identity’s page and counts both devices', async () => {
      const recipient = await registerRecipient()
      expectEmpty(await attest(recipient, await attestationFor(old)), 201)
      const tokens = (await exchange(recipient)).body as TokenBody

      expectDevicePage(await deviceRows(tokens.access_token), NEW_DEVICE)
      expectDevicePage(await deviceRows(old.accessToken), 'transferer')

      expect(await devicesCount(tokens, keyB)).toBe(2)
      expect(await devicesCount(await refresh(old), keyA)).toBe(2)
    })

    it('keeps the new device listed and counted after a refresh with a later transfer code pending', async () => {
      const first = await registerRecipient()
      const second = await startTransfer(first.clientId)
      expectEmpty(await attest(first, await attestationFor(old)), 201)
      const tokens = (await exchange(first)).body as TokenBody

      await refresh({ clientId: first.clientId, refreshToken: tokens.refresh_token })
      expect(statusOf(first)).toBe(DeviceCodeStatus.Completed)
      expectPending(second)

      const again = await refresh({ clientId: first.clientId, refreshToken: tokens.refresh_token })
      expectDevicePage(await deviceRows(again.access_token), NEW_DEVICE)
      expect(await devicesCount(again, keyB)).toBe(2)
      expect(await devicesCount(await refresh(old), keyA)).toBe(2)
    })

    it('keeps an enrolled device on its identity when its own transfer code is approved at the counter', async () => {
      const transfer = await startTransfer(old.clientId)
      await http()
        .post(`/test/idv/v1/verifications/${transfer.userCode}/decision`)
        .send({ channel: 'COUNTER', decision: 'APPROVE' })
        .expect(200)
      expect(statusOf(transfer)).toBe(DeviceCodeStatus.Approved)

      const enrolment = (
        await http()
          .post('/device/token')
          .type('form')
          .send({ client_id: old.clientId, grant_type: DEVICE_CODE_GRANT, device_code: old.deviceCode })
          .expect(200)
      ).body as TokenBody
      expect(await devicesCount(enrolment, keyA)).toBe(1)
      expect(await deviceRows(enrolment.access_token)).toEqual([expect.stringContaining('(this device)')])

      const refreshed = await refresh({ clientId: old.clientId, refreshToken: enrolment.refresh_token })
      expect(statusOf(transfer)).toBe(DeviceCodeStatus.Completed)
      expect(
        await devicesCount(await refresh({ clientId: old.clientId, refreshToken: refreshed.refresh_token }), keyA)
      ).toBe(1)
      expect(await deviceRows(refreshed.access_token)).toEqual([expect.stringContaining('(this device)')])
    })
  })

  describe('a pending email verification', () => {
    /** A card-form code on a new client with an email verification begun; `confirm` is the app's PUT. */
    const emailOnCardForm = async (persona: (typeof PERSONAS)[number], address: string) => {
      const clientId = await registerClient()
      const card = await http()
        .post('/device/devicecode')
        .type('form')
        .send({ client_id: clientId, card_serial_number: persona.csn, birth_date: persona.birthDate })
        .expect(200)
      const body = card.body as { device_code: string; user_code: string }
      const cardCode: Recipient = { clientId, deviceCode: body.device_code, userCode: body.user_code }
      const preVerification = await new SignJWT({ client_id: clientId, device_code: cardCode.deviceCode })
        .setProtectedHeader({ alg: 'RS512' })
        .sign(keyB)
      const started = await http()
        .post('/evidence/v1/emails')
        .set(bearer(preVerification))
        .send({ email_address: address })
        .expect(201)
      const id = (started.body as { email_address_id: number }).email_address_id
      const confirm = () =>
        http().put(`/evidence/v1/emails/${id}`).set(bearer(preVerification)).send({ verification_code: '123456' })
      return { cardCode, confirm }
    }

    it('does not confirm onto the old device’s identity after the card-form code is transferred', async () => {
      const { cardCode, confirm } = await emailOnCardForm(PERSONAS[1], 'velma.late@example.test')

      expectEmpty(await attest(cardCode, await attestationFor(old)), 201)
      expect((await confirm()).status).toBe(404)
      const record = app.get(DeviceCodeStore).get(cardCode.deviceCode)
      expect(record?.emailVerification).toBeUndefined()
      expect(record?.verifiedEmail).toBeUndefined()
    })

    const transferredUserinfo = async (cardCode: Recipient) => {
      expectEmpty(await attest(cardCode, await attestationFor(old)), 201)
      const tokens = (await exchange(cardCode)).body as TokenBody
      const userinfo = await http().get('/device/userinfo').set(bearer(tokens.access_token)).buffer(true)
      return encryptedClaims(userinfo.text, keyB, published)
    }

    const nextAuthorization = async (clientId: string, persona: (typeof PERSONAS)[number]) =>
      (
        await http()
          .post('/device/devicecode')
          .type('form')
          .send({ client_id: clientId, card_serial_number: persona.csn, birth_date: persona.birthDate })
          .expect(200)
      ).body as { verified_email?: string }

    it('leaves an address confirmed for the card-form identity off the old device’s identity after the transfer', async () => {
      const { cardCode, confirm } = await emailOnCardForm(PERSONAS[1], 'velma.early@example.test')
      await confirm().expect(200)

      const claims = await transferredUserinfo(cardCode)
      expect(claims).toMatchObject({ given_name: 'Shaggy' })
      expect(claims).not.toHaveProperty('email')
      expect(claims).not.toHaveProperty('email_verified')
      expect(await nextAuthorization(cardCode.clientId, PERSONAS[0])).not.toHaveProperty('verified_email')
    })

    it('keeps an address confirmed for the same identity the transfer links', async () => {
      const { cardCode, confirm } = await emailOnCardForm(PERSONAS[0], 'shaggy.early@example.test')
      await confirm().expect(200)

      expect(await transferredUserinfo(cardCode)).toMatchObject({
        email: 'shaggy.early@example.test',
        email_verified: true,
      })
      // Hand-written (first and last character of the local part kept).
      expect((await nextAuthorization(cardCode.clientId, PERSONAS[0])).verified_email).toBe('s**********y@example.test')
    })
  })

  describe('the status poll', () => {
    it('answers 200, 503, 200 around a one-shot fault, and 404 for a jti nobody used', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const jti = jtiFrom(attestation)
      expectEmpty(await attest(recipient, attestation), 201)
      expectEmpty(await poll(old.accessToken, jti), 200)

      await setScenario({ route: 'attestations_status', client_id: old.clientId, fault: f503, lifetime: 'once' })
      expect((await poll(old.accessToken, jti)).status).toBe(503)
      expectEmpty(await poll(old.accessToken, jti), 200)
      expectEmpty(await poll(old.accessToken, randomUUID()), 404)
    })

    it('answers 401 unauthorized with no bearer and 401 invalid_token with an unknown one', async () => {
      const none = await http().get(`${ATTESTATIONS}/${randomUUID()}`)
      expect(none.status).toBe(401)
      expect((none.body as { error: string }).error).toBe('unauthorized')

      const unknown = await poll('not-issued', randomUUID())
      expect(unknown.status).toBe(401)
      expect((unknown.body as { error: string }).error).toBe('invalid_token')
      expect(unknown.headers['www-authenticate']).toContain('invalid_token')
    })

    it('answers 404 to another client’s token on a used jti', async () => {
      const { recipient, attestation } = await unusedTransfer()
      expectEmpty(await attest(recipient, attestation), 201)
      const bystander = await enroll(driver, PERSONAS[1], 'bystander')
      expectEmpty(await poll(bystander.accessToken, jtiFrom(attestation)), 404)
    })

    it('answers 400 to a caller whose mobile app is not Activated, used or not, and recovers when it is', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const jti = jtiFrom(attestation)
      expectEmpty(await attest(recipient, attestation), 201)
      const suspend = () =>
        http().post(`/test/idv/v1/accounts/mobile-app/${old.userCode}/status`).send({ reason: 'REM123' }).expect(200)

      await suspend()
      expectEmpty(await poll(old.accessToken, randomUUID()), 400)
      expectEmpty(await poll(old.accessToken, jti), 400)
      await suspend()
      expectEmpty(await poll(old.accessToken, randomUUID()), 404)
      expectEmpty(await poll(old.accessToken, jti), 200)
    })

    it('answers 400 to a caller whose mobile app has expired', async () => {
      await http()
        .post(`/test/idv/v1/accounts/mobile-app/${old.userCode}/expiry`)
        .send({ expiryDate: '2020-01-01T00:00:00Z' })
        .expect(200)
      expectEmpty(await poll(old.accessToken, randomUUID()), 400)
    })
  })

  describe('a lapsed app', () => {
    it('answers 400 once an Activated app’s expiry has passed, on an unused and a used jti', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const jti = jtiFrom(attestation)
      expectEmpty(await attest(recipient, attestation), 201)
      const expiry = new Date(Date.now() + 60_000)
      await http()
        .post(`/test/idv/v1/accounts/mobile-app/${old.userCode}/expiry`)
        .send({ expiryDate: expiry.toISOString().replace(/\.\d+Z$/, 'Z') })
        .expect(200)
      expectEmpty(await poll(old.accessToken, jti), 200)

      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(expiry.getTime() + 1000)
      expectEmpty(await poll(old.accessToken, randomUUID()), 400)
      expectEmpty(await poll(old.accessToken, jti), 400)
    })
  })

  describe('a fault on the POST', () => {
    it('answers 429 with Retry-After and the page, keeps the code pending, and then answers 201', async () => {
      const { recipient, attestation } = await unusedTransfer()
      await setScenario({
        route: 'attestations',
        client_id: recipient.clientId,
        fault: 'rate_limited',
        lifetime: 'once',
      })

      const limited = await attest(recipient, attestation)
      expect(limited.status).toBe(429)
      expect(limited.headers['retry-after']).toBe('60')
      expect(limited.text).toContain(ERROR_429_TITLE)
      expectPending(recipient)
      expectEmpty(await attest(recipient, attestation), 201)
    })
  })

  describe('the request log and reset', () => {
    it('logs the POST under the new client and the poll under the old one', async () => {
      const { recipient, attestation } = await unusedTransfer()
      await attest(recipient, attestation)
      await poll(old.accessToken, jtiFrom(attestation))

      const posted = (await logOf(recipient)).find((entry) => entry.route === 'attestations')
      expect(posted).toMatchObject({ method: 'POST', path: ATTESTATIONS, status: 201 })
      const polled = (await logOf(old)).find((entry) => entry.route === 'attestations_status')
      expect(polled).toMatchObject({ method: 'GET', path: `${ATTESTATIONS}/${jtiFrom(attestation)}`, status: 200 })
    })

    it('forgets a used QR when the new device is reset, so the old device’s poll goes from 200 to 404', async () => {
      const { recipient, attestation } = await unusedTransfer()
      const jti = jtiFrom(attestation)
      expectEmpty(await attest(recipient, attestation), 201)
      expectEmpty(await poll(old.accessToken, jti), 200)

      await http().post('/__fake/reset').query({ client_id: recipient.clientId }).expect(204)
      expectEmpty(await poll(old.accessToken, jti), 404)
    })
  })

  describe('the control helper', () => {
    const mint = (query: Record<string, string>, target = app) => http(target).post('/__fake/attestations').query(query)

    it('mints an RS512 JWT with the app’s claims, which the POST accepts', async () => {
      const res = await mint({ client_id: old.clientId })
      expect(res.status).toBe(201)
      const issued = res.body as Issued
      expect(decodeProtectedHeader(issued.attestation).alg).toBe('RS512')
      const claims = await signedClaims(issued.attestation, published)
      expect(claims).toMatchObject({ aud: discovery.issuer, iss: old.clientId, sub: old.clientId, jti: issued.jti })
      expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(60)
      expect(issued.jti).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      expect(issued.expires_in).toBe(60)

      const recipient = await registerRecipient()
      expectEmpty(await attest(recipient, issued.attestation), 201)
      expectEmpty(await poll(old.accessToken, issued.jti), 200)
    })

    it('puts the same JWT in url, on the request host, as the app’s extractTransferToken reads it', async () => {
      const issued = (await mint({ client_id: old.clientId })).body as Issued
      const address = app.getHttpServer().address() as { port: number }
      expect(issued.url).toBe(`http://127.0.0.1:${address.port}/static/selfsetup.html?${issued.attestation}`)

      const url = new URL(issued.url)
      expect(/selfsetup\.html$/i.test(url.pathname)).toBe(true)
      expect(url.search.slice(1)).toBe(issued.attestation)
    })

    it('uses PUBLIC_BASE_URL for the url and the audience when it is set', async () => {
      const overrideOld = await enroll(await Driver.create(overrideApp), PERSONAS[0], 'override-old')
      const issued = (await mint({ client_id: overrideOld.clientId }, overrideApp)).body as Issued
      expect(issued.url).toBe(`${OVERRIDE_BASE}/static/selfsetup.html?${issued.attestation}`)
      expect((await signedClaims(issued.attestation, published)).aud).toBe(`${OVERRIDE_BASE}/device/`)
    })

    it('refuses an unknown client with 404 and a client with no approved identity with 409', async () => {
      const unknown = await mint({ client_id: 'never-registered' })
      expect(unknown.status).toBe(404)
      expect(unknown.body as { error: string }).toEqual({ error: 'unknown_client' })

      const pending = await registerRecipient()
      const notEnrolled = await mint({ client_id: pending.clientId })
      expect(notEnrolled.status).toBe(409)
      expect(notEnrolled.body as { error: string }).toEqual({ error: 'client_not_enrolled' })
    })

    it('resolves a usercode to its client', async () => {
      const issued = (await mint({ usercode: old.userCode })).body as Issued
      expect((await signedClaims(issued.attestation, published)).sub).toBe(old.clientId)
    })

    it('answers 400 for two selectors or none, and 404 for an unknown usercode', async () => {
      expect((await mint({ client_id: old.clientId, usercode: old.userCode })).status).toBe(400)
      expect((await mint({})).status).toBe(400)
      const unknown = await mint({ usercode: 'NOSUCHCODE' })
      expect(unknown.status).toBe(404)
      expect(unknown.body as { error: string }).toMatchObject({ error: 'unknown_usercode' })
    })

    it('is in no request-log bucket', async () => {
      await mint({ client_id: old.clientId })
      const unattributed = (await http().get('/__fake/requests').query({ unattributed: 'true' })).body as {
        requests: Entry[]
      }
      for (const entries of [await logOf(old), unattributed.requests]) {
        expect(entries.filter((entry) => entry.path === '/__fake/attestations')).toEqual([])
      }
    })
  })
})
