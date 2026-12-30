import { createPrivateKey } from 'node:crypto'
import type { Server } from 'node:http'

import { Controller, Get, Module } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { decodeJwt, SignJWT } from 'jose'
import request from 'supertest'

import { EvidenceRoute } from '../src/app/evidence/evidence.routes.js'
import { IasRoute } from '../src/common/route-name/route-name.decorator.js'
import { AppConfig } from '../src/config/app-config.js'
import { decryptJwe } from './crypto/decrypt-jwe.js'
import { androidShapedJwk, DEVICE_KEY_A, DEVICE_KEY_B } from './crypto/device-keys.js'
import { TRACED_AT } from './drift/field-lists.js'
import { describeObservation, DriftGuard, type Observation } from './drift/guard.js'
import { appFacingHandlers } from './drift/handlers.js'
import {
  Driver,
  enroll,
  EXPIRED_LABEL,
  FULL_PERSONA,
  journeyCalls,
  PERSONAS,
  runJourney,
  SPARSE_PERSONA,
} from './drift/journey.js'
import { OVERRIDES } from './drift/overrides.js'
import { CONTRACTS, EXEMPT, NO_BODY } from './drift/routes.js'
import {
  ANY_FIELDS,
  SCHEMA_NAMES,
  schemasDigest,
  SNAPSHOT,
  unconstrainedSubschemas,
  violations,
} from './drift/schemas.js'
import { signedClaims } from './drift/tokens.js'
import { createTestApp } from './support/app.js'

const devicePrivateKey = createPrivateKey({ key: DEVICE_KEY_A, format: 'jwk' })
const TERMS = '/cardtap/v3/terms'

type Payload = Record<string, unknown>

const EDIT_ROUTES =
  'Edit test/drift/routes.ts: add each route to CONTRACTS, NO_BODY or EXEMPT, and tag each handler with @RouteName.'

const describeHandler = (h: { method: string; path: string; handler: string }) => `${h.method} ${h.path} (${h.handler})`

describe('drift guard (e2e)', () => {
  let app: NestExpressApplication
  let server: Server
  let guard: DriftGuard
  let driver: Driver

  beforeAll(async () => {
    app = await createTestApp({
      customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({})),
    })
    server = app.getHttpServer()
    ;({ driver, guard } = await runJourney(app))
  }, 60_000)

  afterAll(async () => {
    await app.close()
  })

  const payloadsOf = (schema: string, persona?: string): Payload[] =>
    guard.observations
      .filter((o) => o.schema === schema && (persona === undefined || o.persona === persona))
      .map((o) => o.payload as Payload)

  const payload = (key: Pick<Observation, 'persona' | 'route' | 'part' | 'grant'>): Payload => {
    const found = guard.observations.find((o) => describeObservation(o) === describeObservation(key))
    if (found === undefined) throw new Error(`No observation ${describeObservation(key)}`)
    return structuredClone(found.payload) as Payload
  }

  describe('contract check', () => {
    const rows = Object.entries(CONTRACTS).flatMap(([route, { parts }]) =>
      Object.entries(parts).map(([part, schema]) => ({ route, part, schema }))
    )

    it.each(rows)('$route $part conforms to $schema', ({ route, part, schema }) => {
      const problems = guard.observations
        .filter((o) => o.route === route && o.part === part)
        .map((o) => ({ o, found: violations(schema, o.payload) }))
        .filter(({ found }) => found.length > 0)
        .map(({ o, found }) => `${describeObservation(o)} (${schema}): ${found.join('; ')}`)
      expect(problems).toEqual([])
    })

    it('observes every route, part and persona it expects', () => {
      const calls = journeyCalls()
      const expected = calls.flatMap(({ persona, route, grant }) =>
        Object.keys(CONTRACTS[route]?.parts ?? {}).map((part) => describeObservation({ persona, route, grant, part }))
      )
      const observed = new Set(guard.observations.map((o) => describeObservation(o)))
      expect(expected.filter((key) => !observed.has(key))).toEqual([])
      expect([...observed].filter((key) => !expected.includes(key))).toEqual([])

      const driven = new Set(calls.map((call) => call.route))
      const undriven = [...Object.keys(CONTRACTS), ...Object.keys(NO_BODY)].filter((route) => !driven.has(route))
      expect(
        undriven,
        `Routes the journey never drives: ${undriven.join(', ')}. Add a step in test/drift/journey.ts.`
      ).toEqual([])
    })

    it('answers every empty-body call each persona makes, and only those', () => {
      const expected = journeyCalls()
        .filter(({ route }) => route in NO_BODY)
        .map(({ persona, route }) => `${persona} / ${route}`)
      const answered = guard.empties.map(({ persona, route }) => `${persona} / ${route}`)
      expect(expected.filter((key) => !answered.includes(key))).toEqual([])
      expect(answered.filter((key) => !expected.includes(key))).toEqual([])
    })

    it.each(Object.keys(NO_BODY))('answers %s with an empty body', (route) => {
      expect(guard.empties.filter((e) => e.route === route && e.text !== '')).toEqual([])
    })

    it('reads the registration token audience as the app does, as the client it was registered as', () => {
      expect(driver.audiences).toHaveLength(PERSONAS.length * 3)
      for (const { aud, clientId } of driver.audiences) {
        expect(Array.isArray(aud) && aud.length === 1 ? aud[0] : aud).toBe(clientId)
      }
    })

    it('reports the expired device credential in the id_token a refresh issues', () => {
      expect(
        payload({ persona: EXPIRED_LABEL, route: IasRoute.Token, part: 'id_token', grant: 'refresh_token' })
      ).toMatchObject({
        bcsc_event: 'Expire',
        bcsc_reason: 'Expired by System',
      })
    })
  })

  describe('completeness', () => {
    const handlers = () => appFacingHandlers(app)
    const registered = () => [...Object.keys(CONTRACTS), ...Object.keys(NO_BODY), ...Object.keys(EXEMPT)]

    it('finds a RouteName on every app-facing handler', () => {
      const untagged = handlers()
        .filter((h) => h.name === undefined)
        .map(describeHandler)
      expect(untagged, `Handlers without a RouteName: ${untagged.join(', ')}. ${EDIT_ROUTES}`).toEqual([])
    })

    it('finds each RouteName on one app-facing handler only', () => {
      const names = handlers().map((h) => h.name)
      const shared = [...new Set(names.filter((name, i) => name !== undefined && names.indexOf(name) !== i))]
      const offenders = shared.map(
        (name) =>
          `${name}: ${handlers()
            .filter((h) => h.name === name)
            .map(describeHandler)
            .join(' and ')}`
      )
      expect(offenders, `RouteNames shared by handlers: ${offenders.join('; ')}. ${EDIT_ROUTES}`).toEqual([])
    })

    it('lists every app-facing handler in exactly one of CONTRACTS, NO_BODY and EXEMPT', () => {
      const missing = handlers()
        .filter((h) => h.name !== undefined && !registered().includes(h.name))
        .map(describeHandler)
      expect(missing, `Handlers missing from the registry: ${missing.join(', ')}. ${EDIT_ROUTES}`).toEqual([])

      const served = new Set(handlers().map((h) => h.name))
      const orphans = registered().filter((name) => !served.has(name))
      expect(orphans, `Registry entries with no handler: ${orphans.join(', ')}. ${EDIT_ROUTES}`).toEqual([])

      const twice = registered().filter((name, i) => registered().indexOf(name) !== i)
      expect(twice, `Registry entries in more than one map: ${twice.join(', ')}. ${EDIT_ROUTES}`).toEqual([])
    })

    it('finds a handler a controller inherits', async () => {
      class BaseController {
        @Get('inherited')
        inherited() {}
      }
      @Controller('drift-throwaway')
      class ThrowawayController extends BaseController {}
      @Module({ controllers: [ThrowawayController] })
      class ThrowawayModule {}

      const probe = await createTestApp({ imports: [ThrowawayModule] })
      try {
        expect(appFacingHandlers(probe)).toContainEqual({
          method: 'GET',
          path: '/drift-throwaway/inherited',
          handler: 'ThrowawayController.inherited',
          name: undefined,
        })
      } finally {
        await probe.close()
      }
    })

    it('does not count the control API or the Test API as app-facing', () => {
      const paths = handlers().map((h) => h.path)
      expect(paths.filter((path) => path.startsWith('/__fake') || path.startsWith('/test/'))).toEqual([])
      expect(paths).not.toContain('/oauth2/token')
    })

    it('names only schemas that exist, and uses every one', () => {
      const used = new Set(Object.values(CONTRACTS).flatMap(({ parts }) => Object.values(parts)))
      const unknown = [...used].filter((name) => !SCHEMA_NAMES.includes(name))
      expect(unknown, `CONTRACTS names schemas that do not exist: ${unknown.join(', ')}. ${EDIT_ROUTES}`).toEqual([])
      const unused = SCHEMA_NAMES.filter((name) => !used.has(name))
      expect(unused, `Schemas no CONTRACTS entry uses: ${unused.join(', ')}. ${EDIT_ROUTES}`).toEqual([])
    })
  })

  describe('snapshot', () => {
    it('has call sites traced at the same digest, so a regenerate prompts the re-trace', () => {
      expect(TRACED_AT).toBe(SNAPSHOT.schemasSha256)
    })

    it('matches the digest the generator wrote, so a hand edit to the schemas fails', () => {
      expect(schemasDigest(SNAPSHOT.schemas)).toBe(SNAPSHOT.schemasSha256)
    })

    it('has no schema that accepts anything, except where the app declares `any`', () => {
      const empty = Object.entries(SNAPSHOT.schemas).flatMap(([name, { schema }]) =>
        unconstrainedSubschemas(schema, name + '#')
      )
      const unresolved = empty.filter((pointer) => !ANY_FIELDS.includes(pointer))
      expect(unresolved, `Unresolved types generated as {}: ${unresolved.join(', ')}`).toEqual([])
      expect(
        empty.filter((pointer) => ANY_FIELDS.includes(pointer)),
        'every allowlisted field is still `{}`'
      ).toEqual(ANY_FIELDS)
    })

    it('finds an unresolved type wherever it sits', () => {
      const schema = {
        type: 'object',
        properties: {
          a: {},
          b: { type: 'array', items: {} },
          c: { type: 'object' },
          d: { type: 'object', properties: {} },
        },
        definitions: {
          e: { anyOf: [{}] },
          'Partial<any>': { type: 'object', properties: { f: { type: 'string' } } },
          g: { type: 'object', additionalProperties: {} },
        },
      }
      expect(unconstrainedSubschemas(schema, 'X#')).toEqual([
        'X#/definitions/Partial<any>',
        'X#/properties/a',
        'X#/properties/b/items',
        'X#/properties/c',
        'X#/definitions/e/anyOf/0',
        'X#/definitions/g/additionalProperties',
      ])
    })

    it('names the app source of every schema and lets extra fields pass', () => {
      for (const [name, { source, schema }] of Object.entries(SNAPSHOT.schemas)) {
        expect(source, name).toMatch(/^app\/src\//)
        expect(JSON.stringify(schema), name).not.toContain('"additionalProperties":false')
      }
    })
  })

  describe('a mismatch fails', () => {
    it('fails a missing required field and a changed type', () => {
      const tokens = payload({ persona: 'shaggy', route: IasRoute.Token, part: 'body', grant: 'device_code' })
      expect(violations('TokenResponse', tokens)).toEqual([])

      const { access_token: _removed, ...without } = tokens
      expect(violations('TokenResponse', without)).not.toEqual([])
      expect(violations('TokenResponse', { ...tokens, expires_in: '3600' })).not.toEqual([])
    })

    it('passes an unknown extra field', () => {
      const tokens = payload({ persona: 'shaggy', route: IasRoute.Token, part: 'body', grant: 'device_code' })
      expect(violations('TokenResponse', { ...tokens, an_unknown_field: true })).toEqual([])
    })

    it('keeps the enum the app declares, so the app types were read without being checked', () => {
      const authorization = payload({ persona: 'shaggy', route: IasRoute.DeviceAuthorization, part: 'body' })
      expect(violations('DeviceAuthorizationResponse', authorization)).toEqual([])
      expect(violations('DeviceAuthorizationResponse', { ...authorization, process: '__invalid__' })).not.toEqual([])
    })

    it('checks the video service hours object, not just that it is one', () => {
      const authorization = payload({ persona: FULL_PERSONA.id, route: IasRoute.DeviceAuthorization, part: 'body' })
      const { time_zone: _removed, ...hours } = authorization.video_service_hours as Payload
      expect(violations('DeviceAuthorizationResponse', { ...authorization, video_service_hours: hours })).not.toEqual(
        []
      )
    })

    it.each([null, {}])('fails an email_address_id of %j', (emailAddressId) => {
      const created = payload({ persona: 'shaggy', route: EvidenceRoute.EmailCreate, part: 'body' })
      expect(violations('EmailVerificationFields', created)).toEqual([])
      expect(violations('EmailVerificationFields', { ...created, email_address_id: emailAddressId })).not.toEqual([])
    })
  })

  describe('evidence', () => {
    const metadata = () => payload({ persona: 'anonymous', route: EvidenceRoute.Metadata, part: 'body' })

    it.each(PERSONAS.map(({ id }) => id))('observes a pending, a declined and an approved status for %s', (persona) => {
      const statuses = payloadsOf('VerificationStatusResponseData', persona)
      expect(statuses.map(({ status }) => status)).toEqual(['pending', 'cancelled', 'verified'])
      expect(statuses[1].status_message).toBe('Photo unclear')
      for (const decided of statuses.slice(1)) expect(decided).not.toHaveProperty('avg_turnaround_time_message')
    })

    it('fails a decided status the app would not parse', () => {
      const [, cancelled, verified] = payloadsOf('VerificationStatusResponseData', 'shaggy')
      expect(violations('VerificationStatusResponseData', cancelled)).toEqual([])
      expect(violations('VerificationStatusResponseData', verified)).toEqual([])
      expect(violations('VerificationStatusResponseData', { ...cancelled, status_message: 5 })).not.toEqual([])
      expect(violations('VerificationStatusResponseData', { ...verified, status: 'approved' })).not.toEqual([])
    })

    it('fails a photo response without the label the app requires', () => {
      const photo = payload({ persona: 'shaggy', route: EvidenceRoute.PhotoCreate, part: 'body' })
      expect(violations('UploadEvidenceResponseData', photo)).toEqual([])
      const { label: _removed, ...without } = photo
      expect(violations('UploadEvidenceResponseData', without)).not.toEqual([])
    })

    it('passes the CardProcess names and fails the type’s stale literal and a group outside the app’s union', () => {
      const body = metadata()
      expect(violations('EvidenceMetadataResponseData', body)).toEqual([])

      const staleProcess = structuredClone(body) as { processes: { process: string }[] }
      staleProcess.processes[0].process = 'IDIM L3 Remote Non-photo BCSC Identity Verification'
      expect(violations('EvidenceMetadataResponseData', staleProcess)).not.toEqual([])

      const unknownGroup = structuredClone(body) as { processes: { evidence_types: { group: string }[] }[] }
      unknownGroup.processes[0].evidence_types[0].group = 'Somewhere else'
      expect(violations('EvidenceMetadataResponseData', unknownGroup)).not.toEqual([])
    })
  })

  describe('token verification', () => {
    it('trusts keys[0] only, as the app does', async () => {
      const [first, second] = [androidShapedJwk(DEVICE_KEY_A, 'first'), androidShapedJwk(DEVICE_KEY_B, 'second')]
      const jws = await new SignJWT({ sub: 'x' })
        .setProtectedHeader({ alg: 'RS512', kid: 'second' })
        .sign(createPrivateKey({ key: DEVICE_KEY_B, format: 'jwk' }))
      await expect(signedClaims(jws, { keys: [second, first] })).resolves.toMatchObject({ sub: 'x' })
      await expect(signedClaims(jws, { keys: [first, second] })).rejects.toThrow()
    })
  })

  describe('deliberate faults are exempt', () => {
    const fixture = async () => {
      const faultGuard = new DriftGuard(server)
      const faultDriver = await Driver.create(app, faultGuard)
      const client = await enroll(await Driver.create(app), PERSONAS[0], 'fault')
      return { faultGuard, faultDriver, client }
    }

    const fault = (body: object) =>
      request(server)
        .put('/__fake/scenarios')
        .send({ lifetime: 'once', ...body })
        .expect(200)

    it('exempts a response a global fault replaced, and checks the next one', async () => {
      const faultGuard = new DriftGuard(server)
      await fault({ route: IasRoute.CardtapTerms, global: true, fault: { status: 200, body: { version: 1 } } })
      const faulted = await request(server).get(TERMS)
      expect(violations('TermsOfUseResponseData', faulted.body)).not.toEqual([])
      const args = { persona: 'fault', route: IasRoute.CardtapTerms, method: 'GET', path: TERMS }
      expect(await faultGuard.observe({ ...args, res: faulted, extract: (r) => ({ body: r.body as unknown }) })).toBe(
        'exempt'
      )
      expect(faultGuard.observations).toEqual([])

      const next = await request(server).get(TERMS)
      expect(await faultGuard.observe({ ...args, res: next, extract: (r) => ({ body: r.body as unknown }) })).toBe(
        'checked'
      )
      expect(faultGuard.observations.map((o) => `${o.route} ${o.part}`)).toEqual([`${IasRoute.CardtapTerms} body`])
      expect(faultGuard.observations.flatMap((o) => violations(o.schema, o.payload))).toEqual([])
    })

    it('exempts a response whose JWE a fault broke, without extracting it, and checks the next one', async () => {
      const { faultGuard, faultDriver, client } = await fixture()
      await fault({ route: IasRoute.Userinfo, client_id: client.clientId, fault: { kind: 'jwe_bad_tag' } })
      expect((await faultDriver.userinfo(client)).outcome).toBe('exempt')
      expect(faultGuard.observations).toEqual([])

      expect((await faultDriver.userinfo(client)).outcome).toBe('checked')
      expect(faultGuard.observations.map((o) => `${o.route} ${o.part}`)).toEqual([`${IasRoute.Userinfo} claims`])
      expect(faultGuard.observations.flatMap((o) => violations(o.schema, o.payload))).toEqual([])
    })

    it('exempts a response whose claims a fault edited, although it decrypts and breaks the schema', async () => {
      const { faultGuard, faultDriver, client } = await fixture()
      await fault({ route: IasRoute.Userinfo, client_id: client.clientId, fault: { kind: 'claims', remove: ['sub'] } })
      const { res, outcome } = await faultDriver.userinfo(client)
      expect(outcome).toBe('exempt')
      expect(faultGuard.observations).toEqual([])

      const claims = decodeJwt(decryptJwe(res.text, devicePrivateKey).plaintext)
      expect(violations('UserInfoResponseData', claims)).not.toEqual([])
    })
  })

  describe('request-log pairing', () => {
    const observe = (overrides: Partial<Parameters<DriftGuard['observe']>[0]>) =>
      new DriftGuard(server).observe({
        persona: 'pairing',
        route: IasRoute.Discovery,
        method: 'GET',
        path: '/device/.well-known/openid-configuration',
        res: undefined as never,
        ...overrides,
      })

    it('throws when the call has no log entry', async () => {
      await expect(observe({ clientId: 'a-client-that-never-called' })).rejects.toThrow(
        /no entry for GET .* \(discovery\)/
      )
    })

    it.each([
      ['route', { route: IasRoute.Jwks }],
      ['method', { method: 'POST' }],
      ['path', { path: '/device/other' }],
    ])('throws when the newest entry has another %s', async (_name, overrides) => {
      await request(server).get('/device/.well-known/openid-configuration').expect(200)
      await expect(observe(overrides)).rejects.toThrow(/newest request-log entry/)
    })
  })

  describe('overrides stay honest', () => {
    const generated = (type: string) =>
      SNAPSHOT.schemas[type]?.schema as { required: string[]; properties: Record<string, unknown> }

    it.each(OVERRIDES.map((o) => [`${o.type}.${o.field}`, o] as const))('%s', (_name, override) => {
      const schema = generated(override.type)

      const all = payloadsOf(override.type)
      expect(all.length, 'the journey observes the type').toBeGreaterThan(0)
      const has = (p: Payload) => Object.hasOwn(p, override.field)

      if (override.fix === 'type') {
        expect(schema.properties[override.field]).toEqual(override.appDeclares)
        expect(all.some(has), 'a response carries the field').toBe(true)
        return
      }
      expect(schema.required, 'the app still requires the field').toContain(override.field)
      if (override.sent === 'never') {
        expect(all.filter(has)).toEqual([])
        return
      }
      const full = payloadsOf(override.type, FULL_PERSONA.id)
      const sparse = payloadsOf(override.type, SPARSE_PERSONA.id)
      expect(full.length, 'the full persona is observed').toBeGreaterThan(0)
      expect(sparse.length, 'the sparse persona is observed').toBeGreaterThan(0)
      expect(full.every(has), 'the full persona has it').toBe(true)
      expect(sparse.some(has), 'the sparse persona has none').toBe(false)
    })
  })
})
