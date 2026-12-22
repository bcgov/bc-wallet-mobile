import { BadRequestException, NotFoundException } from '@nestjs/common'
import type { Mock } from 'vitest'

import { InMemoryClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeStatus, InMemoryDeviceCodeStore } from '../../../common/store/device-code.store.js'
import type { StoreResetService } from '../../../common/store/store-reset.service.js'
import type { FaultRefDto, StepDto } from '../dto/scenario.dto.js'
import { RequestLogRepository } from '../repositories/request-log.repository.js'
import { ScenarioRepository } from '../repositories/scenario.repository.js'
import { ClientResolverService } from './client-resolver.service.js'
import type { RouteCatalogService } from './route-catalog.service.js'
import { ScenariosService } from './scenarios.service.js'
import { DEFAULT_MAX_HOLD_MS, TransportFaultService } from './transport-fault.service.js'

const fault = { status: 503 }
const valid = { route: 'token', client_id: 'a', fault, lifetime: 'once' }

describe('ScenariosService', () => {
  let service: ScenariosService
  let scenarios: ScenarioRepository
  let deviceCodes: InMemoryDeviceCodeStore
  let transport: TransportFaultService
  let stores: { resetAll: Mock; reset: Mock }
  const order: string[] = []

  beforeEach(() => {
    order.length = 0
    transport = new TransportFaultService(DEFAULT_MAX_HOLD_MS)
    vi.spyOn(transport, 'cancel').mockImplementation((clientId) => {
      order.push(`cancel:${clientId ?? 'all'}`)
    })
    stores = {
      resetAll: vi.fn(() => order.push('resetAll')),
      reset: vi.fn((clientId: string) => order.push(`reset:${clientId}`)),
    }
    scenarios = new ScenarioRepository()
    const catalog = {
      has: (name: string) => name === 'token' || name === 'device_authorization',
      names: () => ['discovery', 'token'],
    } as unknown as RouteCatalogService
    deviceCodes = new InMemoryDeviceCodeStore()
    service = new ScenariosService(
      scenarios,
      new RequestLogRepository(),
      catalog,
      new ClientResolverService(new InMemoryClientStore(), deviceCodes),
      deviceCodes,
      stores as unknown as StoreResetService,
      transport
    )
  })

  describe('set', () => {
    const rejected: [string, unknown][] = [
      ['a non-object body', 'text'],
      ['an array body', []],
      ['an unknown top-level key', { ...valid, extra: 1 }],
      ['a missing route', { client_id: 'a', fault, lifetime: 'once' }],
      ['an empty route', { ...valid, route: '' }],
      ['an unknown route', { ...valid, route: 'tokne' }],
      ['an empty client_id', { ...valid, client_id: '' }],
      ['global: false', { route: 'token', global: false, fault, lifetime: 'once' }],
      ['no target', { route: 'token', fault, lifetime: 'once' }],
      ['two targets', { ...valid, global: true }],
      ['calls of 0', { ...valid, lifetime: { calls: 0 } }],
      ['calls of 1.5', { ...valid, lifetime: { calls: 1.5 } }],
      ['calls of 1001', { ...valid, lifetime: { calls: 1001 } }],
      ['an unknown lifetime key', { ...valid, lifetime: { calls: 2, extra: 1 } }],
      ['an unknown lifetime', { ...valid, lifetime: 'forever' }],
      ['an empty sequence', { route: 'token', client_id: 'a', sequence: [] }],
      ['a 101-step sequence', { route: 'token', client_id: 'a', sequence: Array<unknown>(101).fill('pass') }],
      ['a bad sequence step', { route: 'token', client_id: 'a', sequence: ['fail'] }],
      ['fault with sequence', { route: 'token', client_id: 'a', fault, sequence: ['pass'] }],
      ['fault without lifetime', { route: 'token', client_id: 'a', fault }],
      ['lifetime without fault', { route: 'token', client_id: 'a', lifetime: 'once' }],
      ['status 199', { ...valid, fault: { status: 199 } }],
      ['status 600', { ...valid, fault: { status: 600 } }],
      ['a fractional status', { ...valid, fault: { status: 503.5 } }],
      ['an unknown fault key', { ...valid, fault: { status: 503, delay: 1 } }],
      ['a body with 204', { ...valid, fault: { status: 204, body: {} } }],
      ['a body with 205', { ...valid, fault: { status: 205, body: 'x' } }],
      ['a body with 304', { ...valid, fault: { status: 304, body: null } }],
      ...['Date', 'Content-Length', 'Transfer-Encoding', 'Connection', 'Keep-Alive', 'Upgrade', 'Trailer', 'TE'].map(
        (name): [string, unknown] => [`header ${name}`, { ...valid, fault: { status: 503, headers: { [name]: '1' } } }]
      ),
      ['a lowercase forbidden header', { ...valid, fault: { status: 503, headers: { date: 'x' } } }],
      ['a header name with a space', { ...valid, fault: { status: 503, headers: { 'Retry After': '1' } } }],
      ['a CRLF header value', { ...valid, fault: { status: 503, headers: { 'X-A': 'a\r\nb: c' } } }],
      ['a boolean header value', { ...valid, fault: { status: 503, headers: { 'X-A': true } } }],
      ['a non-finite header value', { ...valid, fault: { status: 503, headers: { 'X-A': Infinity } } }],
      ['case-duplicate header names', { ...valid, fault: { status: 503, headers: { 'X-A': '1', 'x-a': '2' } } }],
    ]

    it.each(rejected)('rejects %s with 400 and stores nothing', (_name, body) => {
      expect(() => service.set({}, body)).toThrow(BadRequestException)
      expect(scenarios.list()).toEqual([])
    })

    it('answers 400 in the pinned error shape', () => {
      try {
        service.set({}, { ...valid, route: 'tokne' })
        expect.unreachable()
      } catch (error) {
        expect((error as BadRequestException).getResponse()).toEqual({
          error: 'invalid_request',
          error_description: 'unknown route: tokne (known: discovery, token)',
        })
      }
    })

    it('answers 404 for an unknown usercode', () => {
      expect(() => service.set({}, { route: 'token', usercode: 'NOPE', fault, lifetime: 'once' })).toThrow(
        NotFoundException
      )
    })

    it('reaches the same client from a formatted usercode', () => {
      deviceCodes.save({
        deviceCode: 'dc-a',
        userCode: 'ABCDEFGH',
        clientId: 'a',
        status: DeviceCodeStatus.Pending,
        expiresAt: new Date(Date.now() + 60_000),
      })
      const view = service.set({}, { route: 'token', usercode: 'abcd-efgh', fault, lifetime: 'sticky' })
      expect(view.target).toEqual({ client_id: 'a', usercode: 'abcd-efgh' })
      expect(service.list({ usercode: 'ABCD EFGH' }).scenarios).toHaveLength(1)
    })

    it('accepts a malformed but legal Retry-After and stores header values as strings', () => {
      const view = service.set(
        {},
        {
          route: 'token',
          client_id: 'a',
          fault: { status: 429, headers: { 'Retry-After': 'soon-ish', 'X-Count': 7 } },
          lifetime: 'sticky',
        }
      )
      expect(view.fault?.headers).toEqual({ 'Retry-After': 'soon-ish', 'X-Count': '7' })
      expect(view.remaining).toBeNull()
    })

    it('leaves an existing scenario, its id and its cursor untouched when a replacement is invalid', () => {
      const first = service.set({}, { route: 'token', client_id: 'a', sequence: [fault, fault] })
      const applied = service.apply('token', { params: {}, headers: {}, body: { client_id: 'a' } } as never)
      expect(applied.scenarioId).toBe(first.id)
      expect(scenarios.list()[0].remaining).toBe(1)

      expect(() => service.set({}, { route: 'token', client_id: 'a', sequence: [] })).toThrow(BadRequestException)
      expect(scenarios.list()).toMatchObject([{ id: first.id, remaining: 1 }])
    })
  })

  describe('catalogue names', () => {
    const named = (fault: unknown) => ({ route: 'token', client_id: 'a', fault, lifetime: 'once' })
    const description = (body: unknown): string => {
      try {
        service.set({}, body)
      } catch (error) {
        return ((error as BadRequestException).getResponse() as { error_description: string }).error_description
      }
      return expect.unreachable()
    }

    it('expands a name to its fault, and the view carries the name', () => {
      const view = service.set({}, named('authorization_pending'))
      expect(view.fault).toEqual({
        name: 'authorization_pending',
        status: 400,
        body: { error: 'authorization_pending', error_description: 'Authorization pending for code fault-catalogue' },
        headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
      })
      expect(view.lifetime).toBe('once')
    })

    it('gives a token fault the token route cache headers, whichever entry it is, and no other route', () => {
      for (const name of ['authorization_pending', 'rate_limited', 'too_many_attempts']) {
        const view = service.set({}, named(name))
        expect(view.fault?.headers).toMatchObject({ 'Cache-Control': 'no-store', Pragma: 'no-cache' })
      }
      expect(service.set({}, named('rate_limited')).fault?.headers).toEqual({
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
        'Retry-After': '60',
        'Content-Type': 'text/html',
      })
      const card = service.set(
        {},
        { route: 'device_authorization', client_id: 'a', fault: 'card_expired', lifetime: 'once' }
      )
      expect(card.fault?.headers).toBeUndefined()
    })

    it('hands each scenario its own copy of the catalogue fault', () => {
      const first = service.set({}, named('authorization_pending'))
      const second = service.set({}, { ...named('authorization_pending'), client_id: 'b' })
      ;(first.fault?.body as { error: string }).error = 'mutated'
      expect(second.fault?.body).toEqual({
        error: 'authorization_pending',
        error_description: 'Authorization pending for code fault-catalogue',
      })

      scenarios.clearAll()
      expect(service.set({}, named('authorization_pending')).fault?.body).toEqual(second.fault?.body)
    })

    it('accepts a sequence mixing a name, pass and a raw fault', () => {
      const view = service.set(
        {},
        { route: 'token', client_id: 'a', sequence: ['authorization_pending', 'pass', fault] }
      )
      expect(view.sequence).toMatchObject([{ name: 'authorization_pending', status: 400 }, 'pass', { status: 503 }])
      expect(view.remaining).toBe(3)
    })

    it.each([
      ['an unknown name', 'tokne'],
      ['a name for another route', 'card_expired'],
      ['an inherited property name', 'constructor'],
      ['__proto__', '__proto__'],
    ])('rejects %s with 400 and stores nothing', (_name, value) => {
      expect(() => service.set({}, named(value))).toThrow(BadRequestException)
      expect(() => service.set({}, { route: 'token', client_id: 'a', sequence: [value] })).toThrow(BadRequestException)
      expect(scenarios.list()).toEqual([])
    })

    it('reserves pass for sequences', () => {
      expect(() => service.set({}, named('pass'))).toThrow(BadRequestException)
      expect(scenarios.list()).toEqual([])
    })

    it('lists the names valid for the route, sorted, when a name is unknown', () => {
      const text = description(named('tokne'))
      const names = /\(known for token: (.*)\)$/.exec(text)?.[1].split(', ') ?? []
      expect(names).toEqual([...names].sort())
      expect(names).toEqual(expect.arrayContaining(['authorization_pending', 'client_not_found', 'rate_limited']))
      expect(names).not.toContain('card_expired')
      expect(names).not.toContain('unsupported_os_version')
    })

    it('names the allowed routes when a name is set on another route', () => {
      expect(description(named('card_expired'))).toBe(
        'fault card_expired is not for route token (routes: device_authorization)'
      )
    })

    it('keeps the existing scenario when a named replacement is invalid', () => {
      const first = service.set({}, { route: 'token', client_id: 'a', sequence: [fault, fault] })
      expect(() => service.set({}, named('card_expired'))).toThrow(BadRequestException)
      expect(scenarios.list()).toMatchObject([{ id: first.id, remaining: 2 }])
    })

    it('keeps a partly consumed scenario, and its next step, when the replacement fails on a later step', () => {
      const first = service.set({}, { route: 'token', client_id: 'a', sequence: [fault, 'invalid_grant'] })
      const req = { params: {}, headers: {}, body: { client_id: 'a' } } as never
      expect(service.apply('token', req).scenarioId).toBe(first.id)

      expect(() =>
        service.set({}, { route: 'token', client_id: 'a', sequence: ['authorization_pending', 'card_expired'] })
      ).toThrow(BadRequestException)
      expect(scenarios.list()).toMatchObject([{ id: first.id, remaining: 1 }])
      expect(service.apply('token', req)).toMatchObject({
        scenarioId: first.id,
        fault: { name: 'invalid_grant', status: 400 },
      })
    })
  })

  describe('transport faults', () => {
    const transportFault = (fault: unknown) => ({ route: 'token', client_id: 'a', fault, lifetime: 'once' })
    const description = (body: unknown): string => {
      try {
        service.set({}, body)
      } catch (error) {
        return ((error as BadRequestException).getResponse() as { error_description: string }).error_description
      }
      return expect.unreachable()
    }

    it.each([
      ['a kind that is an array', { kind: ['drop'] }],
      ['an empty object kind', { kind: {} }],
      ['a null kind', { kind: null }],
      ['a number kind', { kind: 5 }],
      ['an unknown kind', { kind: 'melt' }],
      ['an inherited property as the kind', { kind: 'constructor' }],
      ['a kind with a status', { kind: 'drop', status: 503 }],
      ['a kind with a body', { kind: 'hang', body: 'x' }],
      ['an extra key', { kind: 'no_date', extra: 1 }],
      ['date_skew with no minutes', { kind: 'date_skew' }],
      ['date_skew minutes of 0', { kind: 'date_skew', minutes: 0 }],
      ['date_skew minutes of 1441', { kind: 'date_skew', minutes: 1441 }],
      ['date_skew minutes of -1441', { kind: 'date_skew', minutes: -1441 }],
      ['date_skew minutes of 1.5', { kind: 'date_skew', minutes: 1.5 }],
      ['date_skew minutes as a string', { kind: 'date_skew', minutes: '6' }],
      ['a crypto kind on the wrong route', { kind: 'jwks_other_key' }],
      ['a crypto kind with a status', { kind: 'jwe_bad_tag', status: 503 }],
      ['a crypto kind with a field it does not take', { kind: 'jwe_bad_tag', ms: 5 }],
      ['ms on hang', { kind: 'hang', ms: 5 }],
      ['latency with no ms', { kind: 'latency' }],
      ['latency ms of 0', { kind: 'latency', ms: 0 }],
      ['latency ms of 1.5', { kind: 'latency', ms: 1.5 }],
      ['latency ms as a string', { kind: 'latency', ms: '5' }],
      ['latency ms above the cap', { kind: 'latency', ms: DEFAULT_MAX_HOLD_MS + 1 }],
    ])('rejects %s with 400 and keeps the existing scenario and its cursor', (_name, fault) => {
      const first = service.set({}, { route: 'token', client_id: 'a', sequence: [{ status: 503 }, { status: 503 }] })
      service.apply('token', { params: {}, headers: {}, body: { client_id: 'a' } } as never)

      expect(() => service.set({}, transportFault(fault))).toThrow(BadRequestException)
      expect(() => service.set({}, { route: 'token', client_id: 'a', sequence: ['pass', fault] })).toThrow(
        BadRequestException
      )
      expect(scenarios.list()).toMatchObject([{ id: first.id, remaining: 1 }])
    })

    it('makes a mixed response and transport fault a type error, and a 400 at runtime', () => {
      // @ts-expect-error the types must refuse a kind with a status; the service calls below check it refuses it at runtime too
      const asFault: FaultRefDto = { kind: 'drop', status: 503 }
      // @ts-expect-error a sequence step is a FaultRefDto, so it must refuse a kind with a body as well
      const asStep: StepDto = { kind: 'hang', body: 'x' }
      expect(() => service.set({}, transportFault(asFault))).toThrow(BadRequestException)
      expect(() => service.set({}, { route: 'token', client_id: 'a', sequence: [asStep] })).toThrow(BadRequestException)
    })

    it('does not put a non-string kind in the message', () => {
      expect(description(transportFault({ kind: ['secret-value'] }))).toBe(
        'fault kind must be a string (known: claims, date_skew, drop, hang, jwe_bad_ciphertext, jwe_bad_tag, jwe_plain_jws, jwe_unsigned_claims, jwe_wrong_key, jwe_wrong_kid, jwks_other_key, jws_alg_none, jws_wrong_key, latency, no_date, patch, registration_other_modulus)'
      )
    })

    it('names the kind and the limit in the other errors', () => {
      expect(description(transportFault({ kind: 'melt' }))).toBe(
        'unknown fault kind: melt (known: claims, date_skew, drop, hang, jwe_bad_ciphertext, jwe_bad_tag, jwe_plain_jws, jwe_unsigned_claims, jwe_wrong_key, jwe_wrong_kid, jwks_other_key, jws_alg_none, jws_wrong_key, latency, no_date, patch, registration_other_modulus)'
      )
      expect(description(transportFault({ kind: 'hang', ms: 5 }))).toBe('unknown hang fault field: ms')
      expect(description(transportFault({ kind: 'latency', ms: 0 }))).toBe(
        `latency ms must be an integer from 1 to ${DEFAULT_MAX_HOLD_MS}`
      )
    })

    it('echoes each kind as set, with no headers, and accepts latency at the cap', () => {
      for (const fault of [
        { kind: 'drop' },
        { kind: 'hang' },
        { kind: 'no_date' },
        { kind: 'latency', ms: 1 },
        { kind: 'latency', ms: DEFAULT_MAX_HOLD_MS },
      ]) {
        const view = service.set({}, transportFault(fault))
        expect(view.fault).toStrictEqual(fault)
      }
    })

    it.each([1440, -1440, 6, -6])('accepts date_skew minutes of %i and echoes it', (minutes) => {
      expect(service.set({}, transportFault({ kind: 'date_skew', minutes })).fault).toStrictEqual({
        kind: 'date_skew',
        minutes,
      })
    })

    it.each([0, 1441, -1441, 1.5, '6'])('refuses date_skew_minutes of %j on a response fault', (minutes) => {
      expect(() => service.set({}, transportFault({ status: 401, date_skew_minutes: minutes }))).toThrow(
        BadRequestException
      )
    })

    it.each([1440, -1440])('accepts date_skew_minutes of %i and lists it', (minutes) => {
      service.set({}, transportFault({ status: 401, body: 'x', date_skew_minutes: minutes }))

      expect(service.list({}).scenarios[0]?.fault).toStrictEqual({ status: 401, body: 'x', date_skew_minutes: minutes })
    })

    it('accepts a crypto kind on the route it can fire on and refuses it elsewhere, naming the routes', () => {
      expect(service.set({}, transportFault({ kind: 'jwe_bad_tag' })).fault).toStrictEqual({ kind: 'jwe_bad_tag' })
      expect(
        description({ route: 'device_authorization', client_id: 'a', fault: { kind: 'jwe_bad_tag' }, lifetime: 'once' })
      ).toBe('fault jwe_bad_tag is not for route device_authorization (routes: token, userinfo)')
    })

    it('accepts a sequence mixing a crypto kind, a catalogue name and pass', () => {
      const view = service.set(
        {},
        { route: 'token', client_id: 'a', sequence: [{ kind: 'jws_alg_none' }, 'authorization_pending', 'pass'] }
      )
      expect(view.sequence).toMatchObject([{ kind: 'jws_alg_none' }, { name: 'authorization_pending' }, 'pass'])
      expect(view.remaining).toBe(3)
    })

    it('hands the interceptor a claims fault with its defaults filled', () => {
      service.set({}, transportFault({ kind: 'claims', set: { exp: 1 } }))
      expect(service.apply('token', { params: {}, headers: {}, body: { client_id: 'a' } } as never).fault).toEqual({
        kind: 'claims',
        target: 'encrypted',
        set: { exp: 1 },
        remove: [],
      })
    })

    it('accepts a sequence mixing a kind, a catalogue name, pass and a raw fault', () => {
      const view = service.set(
        {},
        { route: 'token', client_id: 'a', sequence: [{ kind: 'drop' }, 'authorization_pending', 'pass', fault] }
      )
      expect(view.sequence).toMatchObject([
        { kind: 'drop' },
        { name: 'authorization_pending' },
        'pass',
        { status: 503 },
      ])
      expect(view.remaining).toBe(4)
    })

    it('hands the interceptor the transport fault as set', () => {
      service.set({}, { route: 'token', client_id: 'a', sequence: [{ kind: 'latency', ms: 20 }] })
      expect(service.apply('token', { params: {}, headers: {}, body: { client_id: 'a' } } as never).fault).toEqual({
        kind: 'latency',
        ms: 20,
      })
    })
  })

  describe('reset', () => {
    it('ends the holds before it clears any state', () => {
      service.reset({}, {})
      service.reset({ client_id: 'a' }, {})
      expect(order).toEqual(['cancel:all', 'resetAll', 'cancel:a', 'reset:a'])
    })

    it('ends the holds of the client behind a usercode', () => {
      deviceCodes.save({
        deviceCode: 'dc-a',
        userCode: 'ABCDEFGH',
        clientId: 'a',
        status: DeviceCodeStatus.Pending,
        expiresAt: new Date(Date.now() + 60_000),
      })
      service.reset({ usercode: 'abcd-efgh' }, {})
      expect(order).toEqual(['cancel:a', 'reset:a'])
    })
  })

  describe('endHeldCalls', () => {
    it("ends only that client's holds and leaves its state alone", () => {
      service.set({}, valid)

      service.endHeldCalls('a')

      expect(order).toEqual(['cancel:a'])
      expect(service.list({ client_id: 'a' }).scenarios).toHaveLength(1)
    })
  })

  describe('selectors', () => {
    it.each([
      ['an unknown key', { bogus: '1' }],
      ['an empty value', { client_id: '' }],
      ['a repeated key', { client_id: ['a', 'b'] }],
      ['two selectors', { client_id: 'a', global: 'true' }],
      ['global=false', { global: 'false' }],
      ['unattributed on clear', { unattributed: 'true' }],
    ])('rejects %s on clear', (_name, query) => {
      expect(() => service.clear(query)).toThrow(BadRequestException)
    })

    it('requires a selector on clear and on requests', () => {
      expect(() => service.clear({})).toThrow(BadRequestException)
      expect(() => service.requests({})).toThrow(BadRequestException)
    })

    it('rejects a body on reset, whatever its content type', () => {
      expect(() => service.reset({}, { 'content-length': '11' })).toThrow(BadRequestException)
      expect(() => service.reset({}, { 'content-length': '2' })).toThrow(BadRequestException)
      expect(() => service.reset({}, { 'transfer-encoding': 'chunked' })).toThrow(BadRequestException)
      expect(() => service.reset({ global: 'true' }, {})).toThrow(BadRequestException)
      expect(() => service.reset({ unattributed: 'true' }, {})).toThrow(BadRequestException)
    })
  })
})
