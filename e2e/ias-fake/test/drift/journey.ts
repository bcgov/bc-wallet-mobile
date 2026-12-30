import { createPrivateKey } from 'node:crypto'

import type { NestExpressApplication } from '@nestjs/platform-express'
import type { JSONWebKeySet } from 'jose'
import { SignJWT, UnsecuredJWT } from 'jose'
import request from 'supertest'

import { AttestationRoute } from '../../src/app/attestation/attestation.routes.js'
import { CardtapRoute } from '../../src/app/cardtap/cardtap.routes.js'
import { EvidenceRoute } from '../../src/app/evidence/evidence.routes.js'
import { VideoRoute } from '../../src/app/video/video.routes.js'
import { IasRoute } from '../../src/common/route-name/route-name.decorator.js'
import { CardType, type Identity, IdentityStore, SEED_IDENTITIES } from '../../src/common/store/identity.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from '../crypto/device-keys.js'
import { DriftGuard, type ObserveArgs } from './guard.js'
import { encryptedClaims, signedClaims } from './tokens.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const JWT_BEARER = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const ATTESTATION_SECONDS = 60
const CONFIRMATION_CODE = '123456'
const PAST_EXPIRY = '2020-01-01T00:00:00Z'

const devicePrivateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })

export type Persona = { id: string; csn: string; birthDate: string; confirmsEmail: boolean }

const seeded = (id: string): Persona => {
  const identity = SEED_IDENTITIES.find((candidate) => candidate.id === id)
  if (identity?.csn === undefined) throw new Error(`No seeded card holder ${id}`)
  return { id, csn: identity.csn, birthDate: identity.birthdate, confirmsEmail: true }
}

const FULL: Identity = {
  id: 'drift-full',
  cardType: CardType.Combo,
  csn: 'C99000101',
  birthdate: '1990-02-28',
  givenName: 'Norville',
  middleNames: 'Quincy Lee',
  familyName: 'Tester',
  gender: 'F',
  verifiedEmail: 'norville@example.test',
  verificationOptions: 'video_call back_check counter',
  address: {
    streetAddress: '742 Sample Avenue',
    locality: 'Kelowna',
    region: 'BC',
    postalCode: 'V1Y 0A1',
    country: 'CA',
  },
}

const SPARSE: Identity = {
  id: 'drift-sparse',
  cardType: CardType.NonPhoto,
  csn: 'C99000102',
  birthdate: '1985-07-01',
  givenName: '',
  familyName: '',
  address: { streetAddress: '', locality: '', region: '', postalCode: '', country: '' },
}

export const FULL_PERSONA: Persona = { id: 'full', csn: FULL.csn ?? '', birthDate: FULL.birthdate, confirmsEmail: true }
export const SPARSE_PERSONA: Persona = {
  id: 'sparse',
  csn: SPARSE.csn ?? '',
  birthDate: SPARSE.birthdate,
  confirmsEmail: false,
}
export const PERSONAS: Persona[] = [
  seeded('shaggy'),
  seeded('velma'),
  seeded('daphne'),
  seeded('scrappy'),
  FULL_PERSONA,
  SPARSE_PERSONA,
]

/** Where the app's expiry leg is observed: a registered, approved client whose device credential has expired. */
export const EXPIRED_LABEL = 'expired'

/** Where the app's account transfer is observed: the old device shows the QR, the new device scans it. */
export const TRANSFERER_LABEL = 'transferer'
export const TRANSFEREE_LABEL = 'transferee'

export const savePersonas = (app: NestExpressApplication): void => {
  app.get(IdentityStore).save(structuredClone(FULL))
  app.get(IdentityStore).save(structuredClone(SPARSE))
}

export type Client = {
  persona: Persona
  /** What the guard records the client's observations under. */
  label: string
  clientId: string
  registrationToken: string
  userCode: string
  deviceCode: string
  accessToken: string
  refreshToken: string
}

/** A client with no state yet: the register step fills in its id and token. */
export const newClient = (persona: Persona, label = persona.id): Client => ({
  persona,
  label,
  clientId: '',
  registrationToken: '',
  userCode: '',
  deviceCode: '',
  accessToken: '',
  refreshToken: '',
})

export type Step = { res: request.Response; outcome: 'checked' | 'exempt' | undefined }

type Paths = Record<
  | 'registration'
  | 'jwks'
  | 'deviceAuthorization'
  | 'barcodes'
  | 'token'
  | 'attestations'
  | 'userinfo'
  | 'clientMetadata'
  | 'account'
  | 'accountDevices'
  | 'cardtap'
  | 'evidence'
  | 'emails'
  | 'video',
  string
>

type TokenBody = { access_token: string; refresh_token: string }
type RegistrationBody = {
  client_id: string
  registration_access_token: string
  jwks: { keys: { kid: string; n: string }[] }
}
type Discovery = Record<string, string>

const pathOf = (url: string | undefined): string => new URL(url ?? '').pathname

/** A value the next request reuses from a response: its absence fails naming the call and the field. */
const isAbsent = (value: unknown): boolean => value === undefined || value === null || value === ''

const need = <T>(res: request.Response, call: { label: string; route: string }, field: string): T => {
  const value = (res.body as Record<string, unknown> | undefined)?.[field]
  if (isAbsent(value)) {
    throw new Error(
      `${call.label} / ${call.route}: the response (status ${res.status}) has no ${field}, which the next request needs`
    )
  }
  return value as T
}

const modulusBytes = (n: string): string =>
  Buffer.from(n, 'base64')
    .toString('hex')
    .replace(/^(00)+/, '')

/** The app's confirmRegisteredKey on a created registration: the modulus it sent must be in the echoed jwks. */
const confirmKeyRegistered = (label: string, sentN: string, body: RegistrationBody): void => {
  const sent = modulusBytes(sentN)
  if (!body.jwks.keys.some((key) => modulusBytes(key.n) === sent)) {
    throw new Error(`${label} / ${IasRoute.Register}: the echoed jwks does not contain the modulus the client sent`)
  }
}

const urisFrom = (res: request.Response): string[] => {
  const body = res.body as { upload_uri: string }[] | { upload_uri: string }
  return (Array.isArray(body) ? body : [body]).map((upload) => upload.upload_uri)
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })

const registrationBody = (jwk: object, label: string, extra: object = {}) => ({
  client_name: `Drift ${label}`,
  redirect_uris: ['http://localhost:8080/'],
  grant_types: ['authorization_code'],
  token_endpoint_auth_method: 'private_key_jwt',
  jwks: { keys: [jwk] },
  device_info: new UnsecuredJWT({ attestation: 'drift' }).encode(),
  application_type: 'native',
  ...extra,
})

/** The routes the app calls before it has a client: no bearer, so the fake logs them as unattributed. */
const ANONYMOUS: Record<string, (paths: Paths) => { method: 'GET' | 'POST'; path: string }> = {
  [IasRoute.Discovery]: () => ({ method: 'GET', path: DISCOVERY }),
  [IasRoute.Jwks]: (paths) => ({ method: 'GET', path: paths.jwks }),
  [IasRoute.CardtapStatus]: () => ({ method: 'GET', path: '/cardtap/v3/status/android/mobile_card' }),
  [IasRoute.CardtapTerms]: () => ({ method: 'GET', path: '/cardtap/v3/terms' }),
  [IasRoute.Nonces]: () => ({ method: 'POST', path: '/device/nonces/android' }),
  [EvidenceRoute.Metadata]: (paths) => ({ method: 'GET', path: `${paths.evidence}/metadata` }),
}

export const ANONYMOUS_ROUTES: string[] = Object.keys(ANONYMOUS)

/**
 * Drives the fake as the app does, one request at a time. With a guard, each response is observed straight after
 * its request, so the guard reads the right request-log entry; without one, the driver only sets up state.
 */
export class Driver {
  /** The `aud` of each registration token, with the client id it must name. */
  readonly audiences: { clientId: string; aud: unknown }[] = []

  private constructor(
    private readonly app: NestExpressApplication,
    private readonly paths: Paths,
    private readonly published: JSONWebKeySet,
    private readonly issuer: string,
    readonly guard: DriftGuard | undefined
  ) {}

  static async create(app: NestExpressApplication, guard?: DriftGuard): Promise<Driver> {
    const server = app.getHttpServer()
    const discovery = (await request(server).get(DISCOVERY)).body as Discovery
    const published = (await request(server).get(pathOf(discovery.jwks_uri))).body as JSONWebKeySet
    const paths: Paths = {
      registration: pathOf(discovery.registration_endpoint),
      jwks: pathOf(discovery.jwks_uri),
      deviceAuthorization: pathOf(discovery.device_authorization_endpoint),
      barcodes: pathOf(discovery.barcodes_endpoint),
      token: pathOf(discovery.token_endpoint),
      attestations: pathOf(discovery.attestation_endpoint),
      userinfo: pathOf(discovery.userinfo_endpoint),
      clientMetadata: pathOf(discovery.client_metadata_endpoint),
      account: pathOf(discovery.account_endpoint),
      accountDevices: pathOf(discovery.account_devices_endpoint),
      cardtap: pathOf(discovery.cardtap_endpoint),
      evidence: pathOf(discovery.evidence_endpoint),
      emails: `${pathOf(discovery.evidence_endpoint)}/v1/emails`,
      video: `${pathOf(discovery.video_call_endpoint)}/v2`,
    }
    return new Driver(app, paths, published, discovery.issuer ?? '', guard)
  }

  private get server() {
    return this.app.getHttpServer()
  }

  private async observed(args: Omit<ObserveArgs, 'persona'> & { label: string }): Promise<Step> {
    const { label, ...rest } = args
    const outcome = await this.guard?.observe({ ...rest, persona: label })
    return { res: args.res, outcome }
  }

  async anonymous(): Promise<void> {
    for (const [route, locate] of Object.entries(ANONYMOUS)) {
      const { method, path } = locate(this.paths)
      const call = request(this.server)
      const res = await (method === 'GET' ? call.get(path) : call.post(path).type('form').send({ device_id: 'drift' }))
      await this.observed({
        label: 'anonymous',
        route,
        method,
        path,
        res,
        extract: (r) => ({ body: r.body as unknown }),
      })
    }
  }

  /** Registers the client and keeps its id and token. */
  async register(client: Client): Promise<void> {
    const jwk = androidShapedJwk(DEVICE_KEY_A, `drift-${client.label}`)
    const path = this.paths.registration
    const res = await request(this.server).post(path).send(registrationBody(jwk, client.label))
    const call = { label: client.label, route: IasRoute.Register }
    client.clientId = need(res, call, 'client_id')
    client.registrationToken = need(res, call, 'registration_access_token')
    await this.observed({
      ...call,
      method: 'POST',
      path,
      res,
      extract: (r) => {
        confirmKeyRegistered(client.label, jwk.n, r.body as RegistrationBody)
        return this.registrationParts(r, client.clientId)
      },
    })
  }

  readRegistration(client: Client): Promise<void> {
    return this.registrationCall(client, 'get', IasRoute.RegisterRead, (r) =>
      this.registrationParts(r, client.clientId)
    )
  }

  /** Resubmits the same key, which stays `keys[0]`, and keeps the rotated token: the old one answers 401. */
  async updateRegistration(client: Client): Promise<void> {
    const path = `${this.paths.registration}/${client.clientId}`
    const jwk = androidShapedJwk(DEVICE_KEY_A, `drift-${client.label}`)
    const res = await request(this.server)
      .put(path)
      .set(bearer(client.registrationToken))
      .send(registrationBody(jwk, client.label, { client_id: client.clientId }))
    client.registrationToken = need(
      res,
      { label: client.label, route: IasRoute.RegisterUpdate },
      'registration_access_token'
    )
    await this.observed({
      label: client.label,
      route: IasRoute.RegisterUpdate,
      method: 'PUT',
      path,
      clientId: client.clientId,
      res,
      extract: (r) => {
        if ((r.body as RegistrationBody).jwks.keys[0]?.kid !== jwk.kid) {
          throw new Error(`${client.label}: the update did not keep keys[0]`)
        }
        return this.registrationParts(r, client.clientId)
      },
    })
  }

  /** `expectedClientId` is the id the registration token must name: the one the client was registered with. */
  private async registrationParts(res: request.Response, expectedClientId: string) {
    const body = res.body as RegistrationBody
    const claims = await signedClaims(body.registration_access_token, this.published)
    this.audiences.push({ clientId: expectedClientId, aud: claims.aud })
    return { body, registration_access_token: claims }
  }

  deleteRegistration(client: Client): Promise<void> {
    return this.registrationCall(client, 'delete', IasRoute.RegisterDelete)
  }

  private async registrationCall(
    client: Client,
    verb: 'get' | 'delete',
    route: string,
    extract?: ObserveArgs['extract']
  ): Promise<void> {
    const path = `${this.paths.registration}/${client.clientId}`
    const res = await request(this.server)[verb](path).set(bearer(client.registrationToken))
    await this.observed({
      label: client.label,
      route,
      method: verb.toUpperCase(),
      path,
      clientId: client.clientId,
      res,
      extract,
    })
  }

  /** The barcode lookup the app runs before authorizing; it leaves a pending code but not the one later steps use. */
  async barcodes(client: Client): Promise<void> {
    const path = `${this.paths.barcodes}/${client.clientId}`
    const res = await request(this.server)
      .post(path)
      .send({
        barcodes: [
          {
            type: 'PDF_417',
            content_type: 'AAMVA_3TRACK_PDF417',
            iso_iin: '636028',
            birthdate: client.persona.birthDate,
          },
          { type: 'CODE_128', value: client.persona.csn },
        ],
      })
    await this.observed({
      label: client.label,
      route: IasRoute.Barcodes,
      method: 'POST',
      path,
      clientId: client.clientId,
      res,
      extract: (r) => ({ body: r.body as unknown }),
    })
  }

  async authorize(client: Client): Promise<void> {
    const path = this.paths.deviceAuthorization
    const res = await request(this.server).post(path).type('form').send({
      response_type: 'device_code',
      scope: 'openid',
      client_id: client.clientId,
      card_serial_number: client.persona.csn,
      birth_date: client.persona.birthDate,
    })
    const call = { label: client.label, route: IasRoute.DeviceAuthorization }
    client.deviceCode = need(res, call, 'device_code')
    client.userCode = need(res, call, 'user_code')
    await this.observed({
      label: client.label,
      route: IasRoute.DeviceAuthorization,
      method: 'POST',
      path,
      clientId: client.clientId,
      res,
      extract: (r) => ({ body: r.body as unknown }),
    })
  }

  /** The transfer form: no card serial number and no birth date, so the code is linked to no one yet. */
  async authorizeTransfer(client: Client): Promise<void> {
    const res = await request(this.server)
      .post(this.paths.deviceAuthorization)
      .type('form')
      .send({ response_type: 'device_code', scope: 'openid', client_id: client.clientId })
    const call = { label: client.label, route: IasRoute.DeviceAuthorization }
    client.deviceCode = need(res, call, 'device_code')
    client.userCode = need(res, call, 'user_code')
  }

  /** The QR JWT the app's old device signs: its claims, RS512, the device key. */
  async attestationFrom(old: Client): Promise<{ attestation: string; jti: string }> {
    const jti = `drift-${old.label}-${Date.now()}`
    const iat = Math.floor(Date.now() / 1000)
    const attestation = await new SignJWT({
      aud: this.issuer,
      iss: old.clientId,
      sub: old.clientId,
      iat,
      exp: iat + ATTESTATION_SECONDS,
      jti,
    })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(devicePrivateKey)
    return { attestation, jti }
  }

  /** The new device's POST, as the app's `verifyAttestation` sends it. */
  async attest(fresh: Client, attestation: string): Promise<void> {
    const path = this.paths.attestations
    const assertion = await new SignJWT({ iss: fresh.clientId, sub: fresh.clientId, aud: this.issuer })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(devicePrivateKey)
    const res = await request(this.server).post(path).type('form').send({
      client_id: fresh.clientId,
      device_code: fresh.deviceCode,
      attestation,
      client_assertion_type: JWT_BEARER,
      client_assertion: assertion,
    })
    await this.observed({
      label: fresh.label,
      route: IasRoute.Attestations,
      method: 'POST',
      path,
      clientId: fresh.clientId,
      res,
    })
  }

  /** The old device's poll with its own access token. */
  async attestationStatus(old: Client, jti: string): Promise<void> {
    const path = `${this.paths.attestations}/${jti}`
    const res = await request(this.server).get(path).set(bearer(old.accessToken))
    await this.observed({
      label: old.label,
      route: AttestationRoute.Status,
      method: 'GET',
      path,
      clientId: old.clientId,
      res,
    })
  }

  private preVerification(client: Client): Promise<string> {
    return new SignJWT({ client_id: client.clientId, device_code: client.deviceCode })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(devicePrivateKey)
  }

  /** Sends an email code and confirms it; the confirmation stores the address on the device's registration. */
  async verifyEmail(client: Client): Promise<void> {
    const headers = bearer(await this.preVerification(client))
    const create = await request(this.server)
      .post(this.paths.emails)
      .set(headers)
      .send({ email_address: `${client.label}@example.test` })
    await this.observed({
      label: client.label,
      route: EvidenceRoute.EmailCreate,
      method: 'POST',
      path: this.paths.emails,
      clientId: client.clientId,
      res: create,
      extract: (r) => ({ body: r.body as unknown }),
    })
    const id = need<number>(create, { label: client.label, route: EvidenceRoute.EmailCreate }, 'email_address_id')
    const path = `${this.paths.emails}/${id}`
    const confirm = await request(this.server).put(path).set(headers).send({ verification_code: CONFIRMATION_CODE })
    await this.observed({
      label: client.label,
      route: EvidenceRoute.EmailConfirm,
      method: 'PUT',
      path,
      clientId: client.clientId,
      res: confirm,
    })
  }

  async video(client: Client): Promise<void> {
    const headers = bearer(await this.preVerification(client))
    const observe = (route: string, method: string, path: string, res: request.Response, withBody = false) =>
      this.observed({
        label: client.label,
        route,
        method,
        path,
        clientId: client.clientId,
        res,
        extract: withBody ? (r) => ({ body: r.body as unknown }) : undefined,
      })
    const http = request(this.server)
    const sessions = `${this.paths.video}/sessions`

    const created = await http
      .post(sessions)
      .set(headers)
      .send({ client_id: client.clientId, device_code: client.deviceCode })
    await observe(VideoRoute.SessionCreate, 'POST', sessions, created, true)
    const sessionId = need<number>(created, { label: client.label, route: VideoRoute.SessionCreate }, 'session_id')
    const sessionPath = `${sessions}/${sessionId}`

    const updated = await http.put(sessionPath).set(headers).send({ status: 'session_ended' })
    await observe(VideoRoute.SessionUpdate, 'PUT', sessionPath, updated)
    const callsPath = `${sessionPath}/calls`
    const call = await http.post(callsPath).set(headers).send({ client_call_id: 'drift-call', status: 'call_ringing' })
    await observe(VideoRoute.CallCreate, 'POST', callsPath, call, true)
    const callPath = `${callsPath}/drift-call`
    const callUpdated = await http.put(callPath).set(headers).send({ status: 'call_in_call' })
    await observe(VideoRoute.CallUpdate, 'PUT', callPath, callUpdated)
    const deleted = await http.delete(sessionPath).set(headers)
    await observe(VideoRoute.SessionDelete, 'DELETE', sessionPath, deleted)
  }

  /** The app asks for these with the pre-verification bearer, after device authorization. */
  async videoHours(client: Client): Promise<void> {
    const headers = bearer(await this.preVerification(client))
    for (const [route, name] of [
      [VideoRoute.Destinations, 'destinations'],
      [VideoRoute.ServiceHours, 'service_hours'],
    ] as const) {
      const path = `${this.paths.video}/${name}`
      const res = await request(this.server).get(path).set(headers)
      await this.observed({
        label: client.label,
        route,
        method: 'GET',
        path,
        clientId: client.clientId,
        res,
        extract: (r) => ({ body: r.body as unknown }),
      })
    }
  }

  private evidenceObserver(client: Client) {
    return (route: string, method: string, path: string, res: request.Response, withBody = false) =>
      this.observed({
        label: client.label,
        route,
        method,
        path,
        clientId: client.clientId,
        res,
        extract: withBody ? (r) => ({ body: r.body as unknown }) : undefined,
      })
  }

  /**
   * The app's send-video capture: a verification, one photo, a video and a document, each uploaded, then submitted
   * and cancelled. Two more submissions follow, which the Test API's SEND_VIDEO channel declines and approves, so
   * the decided status bodies are observed.
   */
  async sendVideo(client: Client): Promise<void> {
    const headers = bearer(await this.preVerification(client))
    const observe = this.evidenceObserver(client)
    const base = `${this.paths.evidence}/v1`
    const { id, sha256, prompts } = await this.startVerification(client, headers, base)
    const captured = await this.captureEvidence(client, headers, base, prompts)
    await this.uploadEvidence(client, headers, captured)

    // As the app does, the submitted sha256 is the refreshed response's.
    const submitPath = `${base}/verifications/${id}`
    const http = request(this.server)
    const submitted = await http.put(submitPath).set(headers).send({ upload_uris: captured.uris, sha256 })
    await observe(EvidenceRoute.VerificationSubmit, 'PUT', submitPath, submitted, true)
    const status = await http.get(submitPath).set(headers)
    await observe(EvidenceRoute.VerificationStatus, 'GET', submitPath, status, true)
    const cancelled = await http.delete(submitPath).set(headers)
    await observe(EvidenceRoute.VerificationCancel, 'DELETE', submitPath, cancelled)

    const declined = { decision: 'DECLINE', userMessage: 'Photo unclear', internalComment: 'Blurry' }
    await this.submitAndDecide(client, headers, base, declined)
    await this.submitAndDecide(client, headers, base, { decision: 'APPROVE' })
  }

  /**
   * A new verification with its own prompts and freshly captured and uploaded evidence, submitted with its own
   * sha256, decided on the SEND_VIDEO channel, then its status read.
   */
  private async submitAndDecide(
    client: Client,
    headers: Record<string, string>,
    base: string,
    decision: Record<string, string>
  ): Promise<void> {
    const observe = this.evidenceObserver(client)
    const http = request(this.server)
    const { id, sha256, prompts } = await this.startVerification(client, headers, base)
    const captured = await this.captureEvidence(client, headers, base, prompts)
    await this.uploadEvidence(client, headers, captured)

    const submitPath = `${base}/verifications/${id}`
    const submitted = await http.put(submitPath).set(headers).send({ upload_uris: captured.uris, sha256 })
    await observe(EvidenceRoute.VerificationSubmit, 'PUT', submitPath, submitted, true)
    await http
      .post(`/test/idv/v1/verifications/${client.userCode}/decision`)
      .send({ channel: 'SEND_VIDEO', ...decision })
      .expect(200)
    const status = await http.get(submitPath).set(headers)
    await observe(EvidenceRoute.VerificationStatus, 'GET', submitPath, status, true)
  }

  /** Creates the verification, then refreshes its prompts, which the app records the video against. */
  private async startVerification(client: Client, headers: Record<string, string>, base: string) {
    const observe = this.evidenceObserver(client)
    const http = request(this.server)
    // The app posts the JSON literal `null`; the body is never read.
    const created = await http
      .post(`${base}/verifications`)
      .set(headers)
      .set('Content-Type', 'application/json; charset=utf-8')
      .send('null')
    await observe(EvidenceRoute.VerificationCreate, 'POST', `${base}/verifications`, created, true)
    const id = need<string>(created, { label: client.label, route: EvidenceRoute.VerificationCreate }, 'id')

    const promptsPath = `${base}/verifications/${id}/prompts`
    const refreshed = await http.get(promptsPath).set(headers)
    await observe(EvidenceRoute.VerificationPrompts, 'GET', promptsPath, refreshed, true)
    const body = refreshed.body as { sha256: string; prompts: { id: number }[] }
    return { id, sha256: body.sha256, prompts: body.prompts }
  }

  private async captureEvidence(
    client: Client,
    headers: Record<string, string>,
    base: string,
    prompts: { id: number }[]
  ): Promise<{ uris: string[]; videoUris: string[] }> {
    const observe = this.evidenceObserver(client)
    const http = request(this.server)
    const image = (label: string) => ({
      label,
      content_type: 'image/jpeg',
      content_length: 6,
      date: 1700000000,
      sha256: 'a'.repeat(64),
    })
    const video = {
      content_type: 'video/mp4',
      content_length: 6,
      date: 1700000000,
      sha256: 'b'.repeat(64),
      duration: 9,
      prompts: prompts.map((prompt, index) => ({ id: prompt.id, prompted_at: index })),
    }
    const documents = { number: '12345678', images: [image('FRONT_SIDE'), image('BACK_SIDE')] }

    const photoRes = await http.post(`${base}/photos`).set(headers).send(image('face'))
    await observe(EvidenceRoute.PhotoCreate, 'POST', `${base}/photos`, photoRes, true)
    const videoRes = await http.post(`${base}/videos`).set(headers).send(video)
    await observe(EvidenceRoute.VideoCreate, 'POST', `${base}/videos`, videoRes, true)
    const documentRes = await http.post(`${base}/documents`).set(headers).send(documents)
    await observe(EvidenceRoute.DocumentCreate, 'POST', `${base}/documents`, documentRes, true)

    const videoUris = urisFrom(videoRes)
    return { uris: [...urisFrom(photoRes), ...videoUris, ...urisFrom(documentRes)], videoUris }
  }

  /** One at a time: the guard pairs a response with the newest request-log entry. */
  private async uploadEvidence(
    client: Client,
    headers: Record<string, string>,
    { uris, videoUris }: { uris: string[]; videoUris: string[] }
  ): Promise<void> {
    const observe = this.evidenceObserver(client)
    for (const uri of uris) {
      const path = pathOf(uri)
      const type = videoUris.includes(uri) ? 'video/mp4' : 'image/jpeg'
      const put = await request(this.server)
        .put(path)
        .set(headers)
        .set('Content-Type', type)
        .send(Buffer.from('bytes!'))
      await observe(EvidenceRoute.Upload, 'PUT', path, put)
    }
  }

  async approve(client: Client): Promise<void> {
    await request(this.server)
      .post(`/test/idv/v1/verifications/${client.userCode}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)
  }

  /** Expires the client's mobile app at a past whole-second timestamp, which the next refresh reports. */
  async expire(client: Client): Promise<void> {
    await request(this.server)
      .post(`/test/idv/v1/accounts/mobile-app/${client.userCode}/expiry`)
      .send({ expiryDate: PAST_EXPIRY })
      .expect(200)
  }

  exchange(client: Client): Promise<void> {
    return this.token(client, 'device_code', { grant_type: DEVICE_CODE_GRANT, device_code: client.deviceCode })
  }

  refresh(client: Client): Promise<void> {
    return this.token(client, 'refresh_token', { grant_type: 'refresh_token', refresh_token: client.refreshToken })
  }

  private async token(client: Client, grant: string, form: Record<string, string>): Promise<void> {
    const path = this.paths.token
    const res = await request(this.server)
      .post(path)
      .type('form')
      .send({ client_id: client.clientId, ...form })
    const call = { label: client.label, route: IasRoute.Token }
    client.accessToken = need(res, call, 'access_token')
    client.refreshToken = need(res, call, 'refresh_token')
    await this.observed({
      label: client.label,
      route: IasRoute.Token,
      method: 'POST',
      path,
      clientId: client.clientId,
      grant,
      res,
      extract: async (r) => {
        const tokens = r.body as TokenBody & { id_token: string }
        return {
          body: tokens,
          id_token: await encryptedClaims(tokens.id_token, devicePrivateKey, this.published),
          access_token: await signedClaims(tokens.access_token, this.published),
          refresh_token: await signedClaims(tokens.refresh_token, this.published),
        }
      },
    })
  }

  /** Returns the step because the fault tests read its response and outcome. */
  userinfo(client: Client): Promise<Step> {
    return this.bearerGet(
      client,
      IasRoute.Userinfo,
      this.paths.userinfo,
      async (r) => ({ claims: await encryptedClaims(r.text, devicePrivateKey, this.published) }),
      true
    )
  }

  async clientMetadata(client: Client): Promise<void> {
    await this.bearerGet(client, IasRoute.ClientMetadata, this.paths.clientMetadata, (r) => ({
      body: r.body as unknown,
    }))
  }

  /** The pages are HTML the app never parses, so neither is observed: the guard has no contract for them. */
  async accountPages(client: Client): Promise<void> {
    const devices = await request(this.server).get(this.paths.accountDevices).set(bearer(client.accessToken))
    this.expectHtml(client, 'account devices page', devices)
    // The name the client registered over HTTP, not a stored fixture, must label its own row.
    const own = devices.text.split('\n').find((line) => line.startsWith('<li>') && line.includes('(this device)'))
    if (own?.includes(registrationBody({}, client.label).client_name) !== true) {
      throw new Error(`${client.label}: the devices page has no current-device row for the registered client_name`)
    }
    this.expectHtml(client, 'account page', await request(this.server).get(this.paths.account))
  }

  private expectHtml(client: Client, call: string, res: request.Response): void {
    const type = String(res.headers['content-type'])
    if (res.status !== 200 || !type.includes('text/html')) {
      throw new Error(`${client.label}: ${call} answered ${res.status} ${type}, expected 200 text/html`)
    }
  }

  /** Issues a code for the client, then logs in with it as the app's manual pairing does. */
  async pair(client: Client): Promise<void> {
    const issued = await request(this.server).post('/__fake/pairing-codes').query({ client_id: client.clientId })
    const call = { label: client.label, route: IasRoute.LoginAssertion }
    const code = need<string>(issued, call, 'pairing_code')
    const path = `${this.paths.cardtap}/v3/mobile/assertion`
    const res = await request(this.server)
      .post(path)
      .set(bearer(client.accessToken))
      .type('form')
      .send({ assertion: await this.pairingAssertion(client, code) })
    await this.observed({
      ...call,
      method: 'POST',
      path,
      clientId: client.clientId,
      res,
      extract: (r) => ({ body: r.body as unknown }),
    })
  }

  /** The claims of the app's `createPairingAssertion`; `remote_pairing_code` is what a typed code sends. */
  private pairingAssertion(client: Client, code: string): Promise<string> {
    return new SignJWT({
      iss: client.clientId,
      aud: this.issuer,
      iat: Math.floor(Date.now() / 1000),
      challenge: code,
      challenge_source: 'remote_pairing_code',
      apns_token: '',
    })
      .setProtectedHeader({ alg: 'RS512' })
      .sign(devicePrivateKey)
  }

  async forgetPairings(client: Client): Promise<void> {
    const path = `${this.paths.cardtap}/v3/devices/${client.clientId}/pairings`
    const res = await request(this.server).delete(path).set(bearer(client.accessToken))
    await this.observed({
      label: client.label,
      route: CardtapRoute.PairingsDelete,
      method: 'DELETE',
      path,
      clientId: client.clientId,
      res,
    })
  }

  private async bearerGet(
    client: Client,
    route: string,
    path: string,
    extract: ObserveArgs['extract'],
    buffer = false
  ): Promise<Step> {
    const res = await request(this.server).get(path).set(bearer(client.accessToken)).buffer(buffer)
    return this.observed({ label: client.label, route, method: 'GET', path, clientId: client.clientId, res, extract })
  }
}

/** One call of the journey: the routes it observes (including empty-body ones) and how to drive it. */
type JourneyStep = {
  routes: string[]
  /** The token route is observed once per grant. */
  grants?: string[]
  appliesTo?: (persona: Persona) => boolean
  run: (driver: Driver, client: Client) => Promise<void>
}

const EXCHANGE_STEP: JourneyStep = {
  routes: [IasRoute.Token],
  grants: ['device_code'],
  run: (driver, client) => driver.exchange(client),
}

const REFRESH_STEP: JourneyStep = {
  routes: [IasRoute.Token],
  grants: ['refresh_token'],
  run: (driver, client) => driver.refresh(client),
}

/** The order matters: the delete resets the client's stores, so it is last and every other call needs the client alive. */
export const PERSONA_STEPS: JourneyStep[] = [
  { routes: [IasRoute.Register], run: (d, c) => d.register(c) },
  { routes: [IasRoute.RegisterRead], run: (d, c) => d.readRegistration(c) },
  { routes: [IasRoute.RegisterUpdate], run: (d, c) => d.updateRegistration(c) },
  { routes: [IasRoute.Barcodes], run: (d, c) => d.barcodes(c) },
  { routes: [IasRoute.DeviceAuthorization], run: (d, c) => d.authorize(c) },
  { routes: [VideoRoute.Destinations, VideoRoute.ServiceHours], run: (d, c) => d.videoHours(c) },
  {
    routes: [EvidenceRoute.EmailCreate, EvidenceRoute.EmailConfirm],
    appliesTo: (persona) => persona.confirmsEmail,
    run: (d, c) => d.verifyEmail(c),
  },
  {
    routes: [
      VideoRoute.SessionCreate,
      VideoRoute.SessionUpdate,
      VideoRoute.CallCreate,
      VideoRoute.CallUpdate,
      VideoRoute.SessionDelete,
    ],
    run: (d, c) => d.video(c),
  },
  {
    routes: [
      EvidenceRoute.VerificationCreate,
      EvidenceRoute.VerificationPrompts,
      EvidenceRoute.PhotoCreate,
      EvidenceRoute.VideoCreate,
      EvidenceRoute.DocumentCreate,
      EvidenceRoute.Upload,
      EvidenceRoute.VerificationSubmit,
      EvidenceRoute.VerificationStatus,
      EvidenceRoute.VerificationCancel,
    ],
    run: (d, c) => d.sendVideo(c),
  },
  EXCHANGE_STEP,
  REFRESH_STEP,
  { routes: [IasRoute.Userinfo], run: (d, c) => d.userinfo(c).then(() => undefined) },
  { routes: [IasRoute.ClientMetadata], run: (d, c) => d.clientMetadata(c) },
  { routes: [IasRoute.LoginAssertion], run: (d, c) => d.pair(c) },
  { routes: [CardtapRoute.PairingsDelete], run: (d, c) => d.forgetPairings(c) },
  { routes: [], run: (d, c) => d.accountPages(c) },
  { routes: [IasRoute.RegisterDelete], run: (d, c) => d.deleteRegistration(c) },
]

type JourneyCall = { persona: string; route: string; grant?: string }

/** Every call the journey observes, from the same tables that drive it. */
export const journeyCalls = (): JourneyCall[] => {
  const calls: JourneyCall[] = ANONYMOUS_ROUTES.map((route) => ({ persona: 'anonymous', route }))
  const add = (persona: string, step: JourneyStep) => {
    for (const route of step.routes) {
      for (const grant of step.grants ?? [undefined]) calls.push({ persona, route, grant })
    }
  }
  for (const persona of PERSONAS) {
    PERSONA_STEPS.filter((step) => step.appliesTo?.(persona) ?? true).forEach((step) => add(persona.id, step))
  }
  add(EXPIRED_LABEL, REFRESH_STEP)
  calls.push({ persona: TRANSFEREE_LABEL, route: IasRoute.Attestations })
  calls.push({ persona: TRANSFERER_LABEL, route: AttestationRoute.Status })
  add(TRANSFEREE_LABEL, EXCHANGE_STEP)
  return calls
}

export const enroll = async (driver: Driver, persona: Persona, label = persona.id): Promise<Client> => {
  const client = newClient(persona, label)
  await driver.register(client)
  await driver.authorize(client)
  await driver.approve(client)
  await driver.exchange(client)
  return client
}

const runExpiry = async (app: NestExpressApplication, driver: Driver): Promise<void> => {
  const setup = await Driver.create(app)
  const client = await enroll(setup, seeded('shaggy'), EXPIRED_LABEL)
  await setup.expire(client)
  await REFRESH_STEP.run(driver, client)
}

/**
 * The account transfer: an old device that is already enrolled shows a QR, and a new device registers, takes the
 * transfer form, posts the QR, and exchanges its device code. The old device polls once the QR is used.
 */
const runTransfer = async (app: NestExpressApplication, driver: Driver): Promise<void> => {
  const setup = await Driver.create(app)
  const old = await enroll(setup, seeded('shaggy'), TRANSFERER_LABEL)
  const fresh = newClient(seeded('shaggy'), TRANSFEREE_LABEL)
  await setup.register(fresh)
  await setup.authorizeTransfer(fresh)

  const { attestation, jti } = await setup.attestationFrom(old)
  await driver.attest(fresh, attestation)
  await driver.attestationStatus(old, jti)
  await EXCHANGE_STEP.run(driver, fresh)
}

export const runJourney = async (app: NestExpressApplication): Promise<{ driver: Driver; guard: DriftGuard }> => {
  savePersonas(app)
  const guard = new DriftGuard(app.getHttpServer())
  const driver = await Driver.create(app, guard)
  await driver.anonymous()
  for (const persona of PERSONAS) {
    const client = newClient(persona)
    for (const step of PERSONA_STEPS) {
      if (step.appliesTo?.(persona) ?? true) await step.run(driver, client)
    }
  }
  await runExpiry(app, driver)
  await runTransfer(app, driver)
  return { driver, guard }
}
