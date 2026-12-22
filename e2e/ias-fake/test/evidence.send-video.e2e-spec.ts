import { createHash, createPrivateKey, randomUUID } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

import type { NestExpressApplication } from '@nestjs/platform-express'
import { SignJWT } from 'jose'
import request from 'supertest'

import { EvidenceUploadService } from '../src/app/evidence/services/evidence-upload.service.js'
import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'
const A = 'client-a'
const B = 'client-b'
const VELMA = { csn: 'C82643367', birthdate: '1995-12-17' }
const REDEEMER = { csn: 'C42606379', birthdate: '1998-11-14' }
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ASSERTION_TYPE = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const privateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const UNAUTHORIZED = { message: 'Unauthorized' }
const CONFLICT = { message: 'Conflict' }
const NOT_FOUND = { message: 'Not Found' }
// The app renders "Requests are usually reviewed {{turnaround}}." around this value (SuccessfullySentScreen.tsx).
const TURNAROUND = 'within 2 business days'

type Discovery = {
  issuer: string
  evidence_endpoint: string
  device_authorization_endpoint: string
  token_endpoint: string
}
type Registration = { deviceCode: string; userCode: string; clientId: string; bearer: string }
type Prompt = { id: number; prompt: string }
type Created = { id: string; sha256: string; prompts: Prompt[] }
type Upload = { label?: string; upload_uri: string }
type Entry = { route: string; status: number | null }
type Held = { request: http.ClientRequest; done: Promise<{ status: number; body: string }> }

const sha256Of = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const form = (pairs: [string, string][]) => pairs.map(([key, value]) => `${key}=${value}`).join('&')

describe('evidence send-video (e2e)', () => {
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

  const preVerificationJwt = (claims: Record<string, string>) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS512' }).sign(privateKey)

  const register = async (clientId: string, person = VELMA): Promise<Registration> => {
    const res = await request(server)
      .post(devicecodePath)
      .type('form')
      .send({ client_id: clientId, card_serial_number: person.csn, birth_date: person.birthdate })
      .expect(200)
    const { device_code: deviceCode, user_code: userCode } = res.body as { device_code: string; user_code: string }
    const bearer = await preVerificationJwt({ client_id: clientId, device_code: deviceCode })
    return { deviceCode, userCode, clientId, bearer }
  }

  const stored = (registration: Registration) =>
    app.get(DeviceCodeStore).get(registration.deviceCode) as DeviceCodeRecord

  const approve = async (registration: Registration) => {
    await request(server)
      .post(`/test/idv/v1/verifications/${registration.userCode}/decision`)
      .send({ channel: 'COUNTER', decision: 'APPROVE' })
      .expect(200)
  }

  const bearerFor = (registration: Registration) => `Bearer ${registration.bearer}`

  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, registration?: Registration) => {
    const req = request(server)[method](path.startsWith('/') ? `${evidencePath}${path}` : path)
    return registration === undefined ? req : req.set('Authorization', bearerFor(registration))
  }

  // The app posts the JSON literal `null` with this exact content type (verifications.post in useEvidenceApi.tsx).
  const createWith = (raw: string, registration?: Registration) => {
    const req = call('post', '/v1/verifications', registration).set('Content-Type', 'application/json; charset=utf-8')
    return req.send(raw)
  }

  const createVerification = async (registration: Registration) =>
    (await createWith('null', registration).expect(201)).body as Created

  const photoBody = (over: Record<string, unknown> = {}) => ({
    label: 'face',
    content_type: 'image/jpeg',
    content_length: 1234,
    date: 1700000000,
    sha256: 'a'.repeat(64),
    ...over,
  })
  const videoBody = (over: Record<string, unknown> = {}) => ({
    content_type: 'video/mp4',
    content_length: 99999,
    date: 1700000000,
    sha256: 'b'.repeat(64),
    duration: 12,
    prompts: [{ id: 1, prompted_at: 0 }],
    ...over,
  })
  const documentBody = (
    images: unknown[] = [photoBody({ label: 'FRONT_SIDE' }), photoBody({ label: 'BACK_SIDE' })]
  ) => ({
    type: 'BC Drivers Licence',
    number: '12345678',
    images,
  })

  const addPhoto = async (registration: Registration, body: object = photoBody()) =>
    (await call('post', '/v1/photos', registration).send(body).expect(201)).body as Upload
  const addVideo = async (registration: Registration, body: object = videoBody()) =>
    (await call('post', '/v1/videos', registration).send(body).expect(201)).body as Upload

  const put = (uri: string, registration: Registration | undefined, bytes: Buffer, type = 'image/jpeg') => {
    const req = call('put', new URL(uri).pathname.replace(evidencePath, ''), registration)
    return req.set('Content-Type', type).send(bytes)
  }

  const submit = (registration: Registration, id: string, body: unknown) =>
    call('put', `/v1/verifications/${id}`, registration).send(body as object)

  const submitted = async (registration: Registration, uris = ['https://example.test/u/1']) => {
    const created = await createVerification(registration)
    await submit(registration, created.id, { upload_uris: uris, sha256: created.sha256 }).expect(200)
    return created
  }

  const expectUnauthorized = (res: request.Response) => {
    expect(res.status).toBe(401)
    expect(res.body).toEqual(UNAUTHORIZED)
  }

  // A raw request, so the test controls when the body ends. Headers go out with the first chunk.
  const openPut = (
    path: string,
    registration: Registration | undefined,
    firstChunk: Buffer,
    type = 'image/jpeg'
  ): Held => {
    const { port } = server.address() as AddressInfo
    const headers: Record<string, string> = { 'Content-Type': type }
    if (registration !== undefined) headers.Authorization = bearerFor(registration)
    let request!: http.ClientRequest
    const done = new Promise<{ status: number; body: string }>((resolve, reject) => {
      request = http.request({ host: '127.0.0.1', port, method: 'PUT', path, headers }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (body += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      })
      request.on('error', reject)
    })
    request.write(firstChunk)
    return { request, done }
  }

  const pathOf = (upload: Upload) => new URL(upload.upload_uri).pathname

  afterEach(() => {
    vi.restoreAllMocks()
  })

  // Server-side signals for the next upload: `firstChunk` resolves once the service has consumed the first chunk of
  // the body, and `settled` once its receive call has finished, by success or by failure.
  const watchNextUpload = () => {
    const uploads = app.get(EvidenceUploadService)
    const receive = uploads.receive.bind(uploads)
    let consumed!: () => void
    let finished!: () => void
    const firstChunk = new Promise<void>((resolve) => (consumed = resolve))
    const settled = new Promise<void>((resolve) => (finished = resolve))
    vi.spyOn(uploads, 'receive').mockImplementationOnce((authorization, ref, contentType, body) => {
      async function* tapped() {
        for await (const chunk of body) {
          yield chunk
          consumed()
        }
      }
      return receive(authorization, ref, contentType, tapped()).finally(finished)
    })
    return { firstChunk, settled }
  }

  describe('verification create body', () => {
    it('answers 401 for the literal null without a bearer', async () => {
      expectUnauthorized(await createWith('null'))
    })

    it('answers 201 for the literal null with a bearer', async () => {
      expect((await createWith('null', await register(A))).status).toBe(201)
    })

    it.each(['{"broken', '', 'plain text', '[1,'])('answers 201 for the body %j, which is never read', async (raw) => {
      expect((await createWith(raw, await register(A))).status).toBe(201)
    })

    // The parser's own error, not a service answer: a drained body would reach the service as missing.
    const expectParserError = (res: request.Response, message: RegExp) => {
      expect(res.status).toBe(400)
      expect(res.body).toEqual({
        message: expect.stringMatching(message) as string,
        error: 'Bad Request',
        statusCode: 400,
      })
    }

    it('keeps the parser on PUT under the prefix: a well-formed submit body is honoured, a malformed one is refused', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      const bad = await call('put', `/v1/verifications/${created.id}`, registration)
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('{"broken')
      expectParserError(bad, /JSON/)
      expect(stored(registration).verifications).toBeUndefined()

      await submit(registration, created.id, { upload_uris: ['https://example.test/u'], sha256: 'x' }).expect(200)
      expect(stored(registration).verifications?.[0].uploadUris).toEqual(['https://example.test/u'])
    })

    it('keeps the parser on a POST to a path under the prefix: malformed is refused, well-formed reaches routing', async () => {
      const registration = await register(A)
      const bad = await call('post', '/v1/verifications/any-id/unknown', registration)
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('{"broken')
      expectParserError(bad, /JSON/)

      const good = await call('post', '/v1/verifications/any-id/unknown', registration).send({ ok: true })
      expect(good.status).toBe(404)
      expect(good.body).toEqual({ error: 'not_implemented' })
    })

    it('drains only POST on the exact path: a malformed PUT to it is refused by the parser', async () => {
      const res = await call('put', '/v1/verifications', await register(A))
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('{"broken')
      expectParserError(res, /JSON/)
    })

    it('leaves the neighbouring emails route on the parser: the literal null is refused by it', async () => {
      const res = await call('post', '/v1/emails', await register(A))
        .set('Content-Type', 'application/json; charset=utf-8')
        .send('null')
      expectParserError(res, /"null" is not valid JSON/)
    })
  })

  describe('metadata', () => {
    it('answers 200 with no Authorization, the app’s process names and its group values', async () => {
      const res = await call('get', '/metadata')
      expect(res.status).toBe(200)
      const { processes } = res.body as {
        processes: { process: string; evidence_types: Record<string, unknown>[] }[]
      }
      expect(processes.map(({ process }) => process)).toEqual([
        'IDIM L3 Remote BCSC Non-Photo Identity Verification',
        'IDIM L3 Remote Non-BCSC Identity Verification',
      ])
      const types = processes.flatMap(({ evidence_types }) => evidence_types)
      expect(new Set(types.map((type) => type.group))).toEqual(
        new Set(['BRITISH COLUMBIA', 'CANADA, OR OTHER LOCATION IN CANADA'])
      )
    })

    it('gives every evidence type the eleven fields the app reads, with the app’s types', async () => {
      const { processes } = (await call('get', '/metadata')).body as {
        processes: { evidence_types: Record<string, unknown>[] }[]
      }
      const types = processes.flatMap(({ evidence_types }) => evidence_types)
      expect(types.length).toBe(7)
      for (const type of types) {
        expect(Object.keys(type).sort()).toEqual(
          [
            'collection_order',
            'document_reference_input_mask',
            'document_reference_label',
            'document_reference_sample',
            'evidence_type',
            'evidence_type_label',
            'group',
            'group_sort_order',
            'has_photo',
            'image_sides',
            'sort_order',
          ].sort()
        )
        expect(typeof type.has_photo).toBe('boolean')
        expect(typeof type.group_sort_order).toBe('number')
        expect(typeof type.sort_order).toBe('number')
        expect(['FIRST', 'SECOND', 'BOTH']).toContain(type.collection_order)
        expect((type.image_sides as unknown[]).length).toBeGreaterThan(0)
      }
    })
  })

  describe('the pre-verification JWT', () => {
    const routes: [string, string][] = [
      ['post', '/v1/verifications'],
      ['get', '/v1/verifications/any-id/prompts'],
      ['put', '/v1/verifications/any-id'],
      ['get', '/v1/verifications/any-id'],
      ['delete', '/v1/verifications/any-id'],
      ['post', '/v1/photos'],
      ['post', '/v1/videos'],
      ['post', '/v1/documents'],
      ['put', '/v1/uploads/anything'],
    ]

    const send = (method: string, path: string, authorization?: string) => {
      const req = request(server)[method as 'get'](`${evidencePath}${path}`)
      return authorization === undefined ? req : req.set('Authorization', authorization)
    }

    it.each(routes)('answers 401 on %s %s without a bearer', async (method, path) => {
      expectUnauthorized(await send(method, path))
    })

    it.each(routes)('answers 401 on %s %s for a JWT naming an unknown device code', async (method, path) => {
      const jwt = await preVerificationJwt({ client_id: A, device_code: 'no-such-code' })
      expectUnauthorized(await send(method, path, `Bearer ${jwt}`))
    })

    it.each(routes)("answers 401 on %s %s for another client's device code", async (method, path) => {
      const a = await register(A)
      const jwt = await preVerificationJwt({ client_id: B, device_code: a.deviceCode })
      expectUnauthorized(await send(method, path, `Bearer ${jwt}`))
    })

    it('answers 401 for a bearer that is not a JWT', async () => {
      expectUnauthorized(await send('post', '/v1/verifications', 'Bearer not-a-jwt'))
    })

    it('accepts a JWT signed with an unrelated key, as the fake verifies no inbound JWT', async () => {
      const a = await register(A)
      const { privateKey: other } = await import('node:crypto').then(({ generateKeyPairSync }) =>
        generateKeyPairSync('rsa', { modulusLength: 2048 })
      )
      const jwt = await new SignJWT({ client_id: A, device_code: a.deviceCode })
        .setProtectedHeader({ alg: 'RS512' })
        .sign(other)
      expect((await send('post', '/v1/verifications', `Bearer ${jwt}`)).status).toBe(201)
    })
  })

  describe('the send-video sequence', () => {
    type Sent = [Upload, Buffer, string]

    const expectIssued = (issued: Created) => {
      expect(typeof issued.id).toBe('string')
      expect(issued.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(issued.prompts.map(({ id }) => id)).toEqual([1, 2, 3])
      for (const prompt of issued.prompts) {
        expect(typeof prompt.prompt).toBe('string')
        expect(prompt.prompt.trim()).not.toBe('')
      }
    }

    const uploadAll = async (registration: Registration, sent: Sent[]) => {
      const [first, second, ...rest] = sent
      const concurrent = await Promise.all([first, second].map(([u, b, t]) => put(u.upload_uri, registration, b, t)))
      const sequential = await Promise.all(rest.map(([u, b, t]) => put(u.upload_uri, registration, b, t)))
      for (const res of [...concurrent, ...sequential]) {
        expect(res.status).toBe(200)
        expect(res.text).toBe('')
      }
    }

    const refOf = (upload: Upload) => new URL(upload.upload_uri).pathname.split('/').pop() ?? ''
    const receivedOf = ([, bytes, type]: Sent) => ({ sha256: sha256Of(bytes), size: bytes.length, contentType: type })

    it('creates, uploads, submits and reports status, and stores what the app declared and what it sent', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      expectIssued(created)

      // The app replaces its prompts with a refreshed GET before recording, and sends that response's sha256.
      const refreshed = (await call('get', `/v1/verifications/${created.id}/prompts`, registration).expect(200))
        .body as Created
      expect(refreshed.id).toBe(created.id)
      expectIssued(refreshed)

      const photo = await addPhoto(registration, photoBody({ label: 'face-label' }))
      expect(photo.label).toBe('face-label')
      const videoPrompts = refreshed.prompts.map(({ id }, index) => ({ id, prompted_at: index }))
      const video = await addVideo(registration, videoBody({ prompts: videoPrompts }))
      expect(Object.keys(video)).toEqual(['upload_uri'])
      const documents = (await call('post', '/v1/documents', registration).send(documentBody()).expect(201))
        .body as Upload[]
      expect(documents.map(({ label }) => label)).toEqual(['FRONT_SIDE', 'BACK_SIDE'])

      const sent: Sent[] = [
        [photo, Buffer.from('photo-bytes-0123456789'), 'image/jpeg'],
        [video, Buffer.from('video-bytes-abcdefghij'), 'video/mp4'],
        [documents[0], Buffer.from('front-bytes-ABCDEFGHIJ'), 'image/jpeg'],
        [documents[1], Buffer.from('back-bytes-KLMNOPQRST'), 'image/jpeg'],
      ]
      await uploadAll(registration, sent)

      const uris = sent.map(([upload]) => upload.upload_uri)
      const result = await submit(registration, created.id, { upload_uris: uris, sha256: refreshed.sha256 })
      expect(result.status).toBe(200)
      expect(result.body).toEqual({ id: created.id, status: 'pending', avg_turnaround_time_message: TURNAROUND })
      const status = await call('get', `/v1/verifications/${created.id}`, registration)
      expect(status.status).toBe(200)
      expect(status.body).toEqual({ id: created.id, status: 'pending', avg_turnaround_time_message: TURNAROUND })

      const record = stored(registration)
      expect(record.evidenceUploads).toEqual([
        {
          ref: refOf(photo),
          kind: 'photo',
          label: 'face-label',
          declared: photoDeclared(),
          received: receivedOf(sent[0]),
        },
        {
          ref: refOf(video),
          kind: 'video',
          declared: { contentType: 'video/mp4', contentLength: 99999, sha256: 'b'.repeat(64) },
          received: receivedOf(sent[1]),
        },
        {
          ref: refOf(documents[0]),
          kind: 'document',
          label: 'FRONT_SIDE',
          declared: photoDeclared(),
          received: receivedOf(sent[2]),
        },
        {
          ref: refOf(documents[1]),
          kind: 'document',
          label: 'BACK_SIDE',
          declared: photoDeclared(),
          received: receivedOf(sent[3]),
        },
      ])
      expect(record.verifications).toEqual([
        { id: created.id, status: 'pending', uploadUris: uris, sha256: refreshed.sha256 },
      ])
    })

    const photoDeclared = () => ({ contentType: 'image/jpeg', contentLength: 1234, sha256: 'a'.repeat(64) })

    it('advertises an upload_uri on the request host, so the Android emulator gets 10.0.2.2', async () => {
      const registration = await register(A)
      const res = await call('post', '/v1/photos', registration).set('Host', '10.0.2.2:3000').send(photoBody())
      expect((res.body as Upload).upload_uri).toMatch(/^http:\/\/10\.0\.2\.2:3000\/evidence\/v1\/uploads\/[0-9a-f-]+$/)
    })

    // Nest's global parsers would consume these bodies and leave the receipt as the empty input's digest.
    describe.each([
      ['application/json', '{"valid":"json"}'],
      ['application/json', '{"broken'],
      ['application/x-www-form-urlencoded', 'a=1&b=two'],
      ['text/plain', 'plain bytes'],
    ])('with Content-Type %s and the body %j', (type, raw) => {
      const bytes = Buffer.from(raw)

      const expectMeasured = (registration: Registration) =>
        expect(stored(registration).evidenceUploads?.[0].received).toEqual({
          sha256: sha256Of(bytes),
          size: bytes.length,
          contentType: type,
        })

      it('measures the raw bytes of a body sent with a Content-Length', async () => {
        const registration = await register(A)
        const photo = await addPhoto(registration)

        const res = await call('put', pathOf(photo).replace(evidencePath, ''), registration)
          .set('Content-Type', type)
          .send(raw)

        expect(res.status).toBe(200)
        expectMeasured(registration)
      })

      it('measures the raw bytes of a chunked body', async () => {
        const registration = await register(A)
        const photo = await addPhoto(registration)

        const held = openPut(pathOf(photo), registration, bytes.subarray(0, 3), type)
        held.request.end(bytes.subarray(3))

        expect((await held.done).status).toBe(200)
        expectMeasured(registration)
      })
    })

    it('still parses a JSON body on a neighbouring PUT whose path is not an upload reference', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      const res = await call('put', `/v1/verifications/${created.id}`, registration).send({ upload_uris: ['u'] })
      expect(res.status).toBe(200)
      expect(stored(registration).verifications?.[0].uploadUris).toEqual(['u'])
    })

    it('accepts a 300 kB upload body', async () => {
      const registration = await register(A)
      const photo = await addPhoto(registration)
      expect((await put(photo.upload_uri, registration, Buffer.alloc(300 * 1024, 7))).status).toBe(200)
    })
  })

  describe('field rules', () => {
    it('accepts numeric date and content_length on photos, videos and documents', async () => {
      const registration = await register(A)
      await addPhoto(registration, photoBody({ date: 1700000000, content_length: 5 }))
      await addVideo(registration, videoBody({ date: 1700000000, content_length: 5 }))
      await call('post', '/v1/documents', registration).send(documentBody()).expect(201)
    })

    it('accepts a string date', async () => {
      const registration = await register(A)
      await addPhoto(registration, photoBody({ date: '2024-01-01' }))
      await addVideo(registration, videoBody({ date: '2024-01-01' }))
    })

    it('omits label from a photo answer when none was sent', async () => {
      const photo = await addPhoto(await register(A), photoBody({ label: undefined }))
      expect(Object.keys(photo)).toEqual(['upload_uri'])
    })

    it('stores a video without declared.sha256 when none was sent', async () => {
      const registration = await register(A)
      await addVideo(registration, videoBody({ sha256: undefined }))
      const [record] = stored(registration).evidenceUploads ?? []
      expect('sha256' in record.declared).toBe(false)
    })

    it.each([
      [{ date: undefined }, 'date is null'],
      [{ date: ' ' }, 'date is null'],
      [{ date: null }, 'date is null'],
      [{ sha256: undefined }, 'sha256 is null'],
      [{ sha256: '' }, 'sha256 is null'],
      [{ content_type: undefined }, 'content_type is null'],
      [{ content_type: ' ' }, 'content_type is null'],
      [{ content_length: undefined }, 'content_length is null'],
      [{ content_length: 0 }, 'content_length is null'],
      [{ content_length: '1234' }, 'content_length is null'],
      [{ date: undefined, sha256: undefined, content_type: undefined, content_length: undefined }, 'date is null'],
      [{ sha256: undefined, content_type: undefined, content_length: undefined }, 'sha256 is null'],
      [{ content_type: undefined, content_length: undefined }, 'content_type is null'],
    ])('answers 400 for the photo fields %j', async (over, message) => {
      const res = await call('post', '/v1/photos', await register(A)).send(photoBody(over))
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
    })

    it.each([
      [{ content_type: 'video/quicktime' }, 'invalid content type'],
      [{ content_type: undefined }, 'invalid content type'],
      [{ date: undefined }, 'invalid date'],
      [{ date: '' }, 'invalid date'],
      [{ content_length: 0 }, 'invalid data'],
      [{ content_length: -1 }, 'invalid data'],
      [{ content_length: undefined }, 'invalid data'],
      [{ content_type: 'x', date: undefined, content_length: 0 }, 'invalid content type'],
      [{ date: undefined, content_length: 0 }, 'invalid date'],
    ])('answers 400 for the video fields %j', async (over, message) => {
      const res = await call('post', '/v1/videos', await register(A)).send(videoBody(over))
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
    })

    it.each([
      [{ ...documentBody(), number: undefined }, 'number is null or empty'],
      [{ ...documentBody(), number: ' ' }, 'number is null or empty'],
      [{ ...documentBody(), images: undefined }, 'images is null or empty'],
      [{ ...documentBody(), images: [] }, 'images is null or empty'],
      [{ ...documentBody(), number: undefined, images: [] }, 'number is null or empty'],
      [documentBody([photoBody({ date: undefined })]), 'date is null'],
      [documentBody([1]), 'date is null'],
      [documentBody([photoBody(), photoBody({ sha256: undefined })]), 'sha256 is null'],
    ])('answers 400 for the document body %j', async (body, message) => {
      const res = await call('post', '/v1/documents', await register(A)).send(body)
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
    })

    it.each([
      ['/v1/photos', 'date is null'],
      ['/v1/videos', 'invalid content type'],
      ['/v1/documents', 'number is null or empty'],
    ])('treats a body that is not a JSON object as empty on %s', async (path, message) => {
      const res = await call('post', path, await register(A))
        .set('Content-Type', 'application/json')
        .send('[1, 2]')
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message })
    })

    it('stores nothing from a document batch whose second image is invalid', async () => {
      const registration = await register(A)
      await addPhoto(registration)
      const snapshot = structuredClone(stored(registration))

      const res = await call('post', '/v1/documents', registration).send(
        documentBody([photoBody({ label: 'FRONT_SIDE' }), photoBody({ label: 'BACK_SIDE', content_length: 0 })])
      )

      expect(res.status).toBe(400)
      expect(stored(registration)).toEqual(snapshot)
    })
  })

  describe('submit', () => {
    it('answers 401 for a bad bearer with an unknown id, and 400 id is invalid with a good bearer', async () => {
      expectUnauthorized(await call('put', '/v1/verifications/not-an-id').send({}))
      const res = await submit(await register(A), 'not-an-id', 'junk')
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ message: 'id is invalid' })
    })

    it.each([[{}], [{ upload_uris: [] }], [{ upload_uris: [1] }], [{ upload_uris: 'x' }]])(
      'answers 400 upload_uris is invalid for %j on a new id and stores nothing',
      async (body) => {
        const registration = await register(A)
        const created = await createVerification(registration)
        const res = await submit(registration, created.id, body)
        expect(res.status).toBe(400)
        expect(res.body).toEqual({ message: 'upload_uris is invalid' })
        expect(stored(registration).verifications).toBeUndefined()
      }
    )

    it('answers 200 pending for a resubmit with any body and keeps the first submission', async () => {
      const registration = await register(A)
      const created = await submitted(registration, ['https://example.test/original'])

      for (const body of [{}, { upload_uris: ['https://example.test/other'] }]) {
        const res = await submit(registration, created.id, body)
        expect(res.status).toBe(200)
        expect(res.body).toMatchObject({ id: created.id, status: 'pending' })
      }
      expect(stored(registration).verifications?.map(({ uploadUris }) => uploadUris)).toEqual([
        ['https://example.test/original'],
      ])
    })

    it('answers 404 after the user cancelled, even for an invalid body', async () => {
      const registration = await register(A)
      const created = await submitted(registration)
      await call('delete', `/v1/verifications/${created.id}`, registration).expect(204)

      for (const body of [{}, { upload_uris: ['x'] }]) {
        const res = await submit(registration, created.id, body)
        expect(res.status).toBe(404)
        expect(res.body).toEqual(NOT_FOUND)
      }
    })

    it('answers 200 with the id, status and a turnaround message the app can display', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      const res = await submit(registration, created.id, { upload_uris: ['u'], sha256: created.sha256 })
      expect(res.body).toEqual({ id: created.id, status: 'pending', avg_turnaround_time_message: TURNAROUND })
    })
  })

  describe('prompts and ids', () => {
    it('answers 400 id is invalid for an id the fake never issued', async () => {
      const registration = await register(A)
      for (const id of [randomUUID(), 'not-an-id']) {
        for (const path of [`/v1/verifications/${id}/prompts`, `/v1/verifications/${id}`]) {
          const res = await call('get', path, registration)
          expect(res.status).toBe(400)
          expect(res.body).toEqual({ message: 'id is invalid' })
        }
        expect((await submit(registration, id, { upload_uris: ['u'] })).status).toBe(400)
        expect((await call('delete', `/v1/verifications/${id}`, registration)).status).toBe(400)
      }
      expect(stored(registration).verifications).toBeUndefined()
    })

    it('never reissues an id, and still knows one across a reset', async () => {
      const first = await createVerification(await register(A))
      await request(server).post('/__fake/reset').expect(204)
      const registration = await register(A)
      const second = await createVerification(registration)
      expect(second.id).not.toBe(first.id)

      const prompts = await call('get', `/v1/verifications/${first.id}/prompts`, registration)
      expect(prompts.status).toBe(200)
      expect((prompts.body as Created).id).toBe(first.id)
      expectUnauthorized(await call('get', `/v1/verifications/${first.id}`, registration))
    })
  })

  describe('cancel', () => {
    it('answers 204 with an empty body, then 404 empty on a repeat, and 404 JSON on status', async () => {
      const registration = await register(A)
      const created = await submitted(registration)

      const first = await call('delete', `/v1/verifications/${created.id}`, registration)
      expect(first.status).toBe(204)
      expect(first.text).toBe('')

      const again = await call('delete', `/v1/verifications/${created.id}`, registration)
      expect(again.status).toBe(404)
      expect(again.text).toBe('')

      const status = await call('get', `/v1/verifications/${created.id}`, registration)
      expect(status.status).toBe(404)
      expect(status.body).toEqual(NOT_FOUND)
    })

    it('answers 404 empty for an id never submitted', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      const res = await call('delete', `/v1/verifications/${created.id}`, registration)
      expect(res.status).toBe(404)
      expect(res.text).toBe('')
    })

    it('answers 401 on status for an id never submitted', async () => {
      const registration = await register(A)
      const created = await createVerification(registration)
      expectUnauthorized(await call('get', `/v1/verifications/${created.id}`, registration))
    })
  })

  describe('upload transfers', () => {
    it('answers 401 before the body ends for a PUT with no bearer, and 404 for an unknown reference', async () => {
      const registration = await register(A)

      const noBearer = openPut(`${evidencePath}/v1/uploads/${randomUUID()}`, undefined, Buffer.from('x'))
      expect(await noBearer.done).toEqual({ status: 401, body: JSON.stringify(UNAUTHORIZED) })
      noBearer.request.destroy()

      const unknown = openPut(`${evidencePath}/v1/uploads/${randomUUID()}`, registration, Buffer.from('x'))
      expect(await unknown.done).toEqual({ status: 404, body: JSON.stringify(NOT_FOUND) })
      unknown.request.destroy()
    })

    it('answers 409 and stores nothing when the registration is approved during the transfer', async () => {
      const registration = await register(A)
      const photo = await addPhoto(registration)
      const watch = watchNextUpload()
      const held = openPut(pathOf(photo), registration, Buffer.from('first'))
      await watch.firstChunk

      await approve(registration)
      held.request.end(Buffer.from('second'))

      expect(await held.done).toEqual({ status: 409, body: JSON.stringify(CONFLICT) })
      expect(stored(registration).evidenceUploads?.[0].received).toBeUndefined()
    })

    it('answers 401 and stores nothing when the client is reset during the transfer', async () => {
      const registration = await register(A)
      const photo = await addPhoto(registration)
      const watch = watchNextUpload()
      const held = openPut(pathOf(photo), registration, Buffer.from('first'))
      await watch.firstChunk

      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)
      held.request.end(Buffer.from('second'))

      expect(await held.done).toEqual({ status: 401, body: JSON.stringify(UNAUTHORIZED) })
      expect(app.get(DeviceCodeStore).get(registration.deviceCode)).toBeUndefined()
    })

    it('keeps the earlier receipt when a replacement upload is interrupted, and replaces it on a full retry', async () => {
      const registration = await register(A)
      const photo = await addPhoto(registration)
      const original = Buffer.from('original-bytes')
      await put(photo.upload_uri, registration, original).expect(200)

      const watch = watchNextUpload()
      const interrupted = openPut(pathOf(photo), registration, Buffer.from('partial'))
      interrupted.done.catch(() => undefined)
      await watch.firstChunk
      interrupted.request.destroy()
      await watch.settled

      expect(stored(registration).evidenceUploads?.[0].received).toEqual({
        sha256: sha256Of(original),
        size: original.length,
        contentType: 'image/jpeg',
      })

      const retry = Buffer.from('retry-bytes-longer')
      await put(photo.upload_uri, registration, retry).expect(200)
      expect(stored(registration).evidenceUploads?.[0].received?.sha256).toBe(sha256Of(retry))
    })
  })

  describe('an approved or completed registration', () => {
    const closedRoutes = async (registration: Registration, photo: Upload) => [
      await call('post', '/v1/photos', registration).send({}),
      await call('post', '/v1/videos', registration).send({}),
      await call('post', '/v1/documents', registration).send({}),
      await put(photo.upload_uri, registration, Buffer.from('x')),
    ]

    it('answers 409 on the four upload routes after an approval, even for an invalid body', async () => {
      const registration = await register(A)
      const photo = await addPhoto(registration)
      await approve(registration)

      for (const res of await closedRoutes(registration, photo)) {
        expect(res.status).toBe(409)
        expect(res.body).toEqual(CONFLICT)
      }
    })

    it('answers 409 once the registration is completed by redeeming and refreshing', async () => {
      const clientId = 'client-redeemer'
      app.get(ClientStore).save({
        clientId,
        registrationAccessToken: `rat-${clientId}`,
        metadata: {},
        jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'device-key-a')] },
        createdAt: new Date('2020-01-02T03:04:05.000Z'),
      })
      const registration = await register(clientId, REDEEMER)
      const photo = await addPhoto(registration)
      await approve(registration)

      const assertion = (code?: string) =>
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

      const exchanged = await token(
        form([
          ['grant_type', DEVICE_CODE_GRANT],
          ['device_code', registration.deviceCode],
          ['code', registration.userCode],
          ['client_id', clientId],
          ['client_assertion_type', ASSERTION_TYPE],
          ['client_assertion', await assertion(registration.userCode)],
        ])
      ).expect(200)
      await token(
        form([
          ['grant_type', 'refresh_token'],
          ['client_id', clientId],
          ['client_assertion_type', ASSERTION_TYPE],
          ['client_assertion', await assertion()],
          ['refresh_token', (exchanged.body as { refresh_token: string }).refresh_token],
        ])
      ).expect(200)
      expect(stored(registration).status).toBe(DeviceCodeStatus.Completed)

      for (const res of await closedRoutes(registration, photo)) {
        expect(res.status).toBe(409)
        expect(res.body).toEqual(CONFLICT)
      }
    })
  })

  describe('isolation', () => {
    it('keeps two clients apart', async () => {
      const a = await register(A)
      const b = await register(B)
      const created = await submitted(a)
      const photo = await addPhoto(a)

      expectUnauthorized(await call('get', `/v1/verifications/${created.id}`, b))
      const foreign = await put(photo.upload_uri, b, Buffer.from('x'))
      expect(foreign.status).toBe(404)
      expect(foreign.body).toEqual(NOT_FOUND)

      const snapshot = structuredClone(stored(a))
      const takeover = await submit(b, created.id, { upload_uris: ['https://example.test/b'], sha256: 'x' })
      expect(takeover.status).toBe(200)
      expect(stored(a)).toEqual(snapshot)
      expect(stored(b).verifications?.map(({ id, uploadUris }) => [id, uploadUris])).toEqual([
        [created.id, ['https://example.test/b']],
      ])

      const bPhoto = await addPhoto(b)
      await request(server).post(`/__fake/reset?client_id=${A}`).expect(204)
      expectUnauthorized(await call('post', '/v1/verifications', a))
      expect((await put(bPhoto.upload_uri, b, Buffer.from('x'))).status).toBe(200)
    })

    it('keeps one client’s two device codes apart', async () => {
      const first = await register(A)
      const second = await register(A)
      expect(second.deviceCode).not.toBe(first.deviceCode)
      const created = await submitted(first)
      const photo = await addPhoto(first)

      expectUnauthorized(await call('get', `/v1/verifications/${created.id}`, second))
      expect((await put(photo.upload_uri, second, Buffer.from('x'))).status).toBe(404)
      const snapshot = structuredClone(stored(first))
      expect((await call('delete', `/v1/verifications/${created.id}`, second)).status).toBe(404)
      expect((await submit(second, created.id, { upload_uris: ['u'], sha256: 'x' })).status).toBe(200)
      expect(stored(first)).toEqual(snapshot)
      expect(stored(first).verifications?.[0].status).toBe('pending')
    })
  })

  describe('scenarios and the request log', () => {
    it('fires a once-only 401 fault on verification create for client A and not for B', async () => {
      const a = await register(A)
      const b = await register(B)
      await request(server)
        .put('/__fake/scenarios')
        .send({ route: 'evidence_verification_create', client_id: A, fault: { status: 401 }, lifetime: 'once' })
        .expect(200)

      expect((await createWith('null', b)).status).toBe(201)
      expect((await createWith('null', a)).status).toBe(401)
      expect((await createWith('null', a)).status).toBe(201)
    })

    it("logs an upload PUT under the bearer's client and the evidence_upload route", async () => {
      const a = await register(A)
      const photo = await addPhoto(a)
      await put(photo.upload_uri, a, Buffer.from('x')).expect(200)

      const log = (await request(server).get(`/__fake/requests?client_id=${A}`)).body as { requests: Entry[] }
      expect(log.requests.map((entry) => [entry.route, entry.status])).toContainEqual(['evidence_upload', 200])
    })
  })
})
