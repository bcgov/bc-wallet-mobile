import { BadRequestException, NotFoundException } from '@nestjs/common'
import type { Mock } from 'vitest'

import { InMemoryClientStore } from '../../../common/store/client.store.js'
import { InMemoryDeviceCodeStore } from '../../../common/store/device-code.store.js'
import type { StoreResetService } from '../../../common/store/store-reset.service.js'
import { RequestLogRepository } from '../repositories/request-log.repository.js'
import { ScenarioRepository } from '../repositories/scenario.repository.js'
import { ClientResolverService } from './client-resolver.service.js'
import type { RouteCatalogService } from './route-catalog.service.js'
import { ScenariosService } from './scenarios.service.js'
import { DEFAULT_MAX_HOLD_MS, TransportFaultService } from './transport-fault.service.js'

const KNOWN_KINDS =
  'claims, date_skew, drop, hang, jwe_bad_ciphertext, jwe_bad_tag, jwe_plain_jws, jwe_unsigned_claims, jwe_wrong_key, jwe_wrong_kid, jwks_other_key, jws_alg_none, jws_wrong_key, latency, no_date, patch, registration_other_modulus'
const SKEW_RANGE = 'a non-zero integer from -1440 to 1440'
const LIFETIME = 'lifetime must be "sticky", "once" or {"calls": 1 to 1000}'
const NOT_A_BODY = 'the body must be a JSON object'
const HEADER_TYPE = 'header X-A must be a string or a number'
const UNKNOWN_TOKEN_FAULT =
  'unknown fault: tokne (known for token: already_verified, assertion_expired_clock_skew, assertion_issued_in_future, authorization_pending, bad_client_assertion, client_not_found, err_299_keys_out_of_sync, err_300_empty_response, error_without_description, expired_token, invalid_grant, invalid_token, no_tokens_returned, rate_limited, refresh_token_not_owned, slow_down, too_many_attempts, user_input_expired_verify_request, verify_not_complete)'

const fault = { status: 503 }
const valid = { route: 'token', client_id: 'a', fault, lifetime: 'once' }
const withFault = (value: unknown) => ({ ...valid, fault: value })
const withHeaders = (headers: unknown) => withFault({ status: 503, headers })
const withStep = (step: unknown) => ({ route: 'token', client_id: 'a', sequence: [step] })
const patchOn = (route: string, patch: unknown) => ({ route, client_id: 'a', fault: patch, lifetime: 'once' })
const request = { params: {}, headers: {}, body: { client_id: 'a' } } as never

const rejection = (run: () => unknown): unknown => {
  try {
    run()
  } catch (error) {
    return error
  }
  return expect.unreachable()
}

const expectBad = (run: () => unknown, description: string) => {
  const error = rejection(run)
  expect(error).toBeInstanceOf(BadRequestException)
  expect((error as BadRequestException).getStatus()).toBe(400)
  expect((error as BadRequestException).getResponse()).toEqual({
    error: 'invalid_request',
    error_description: description,
  })
}

describe('ScenariosService request validation', () => {
  let service: ScenariosService
  let scenarios: ScenarioRepository
  let log: RequestLogRepository
  let transport: TransportFaultService
  let stores: { resetAll: Mock; reset: Mock }
  let cancel: Mock

  const expectBadPut = (body: unknown, description: string) => {
    expectBad(() => service.set({}, body), description)
    expect(scenarios.list()).toEqual([])
  }

  const expectUnknownUsercode = (body: unknown) => {
    const error = rejection(() => service.set({}, body))
    expect(error).toBeInstanceOf(NotFoundException)
    expect((error as NotFoundException).getResponse()).toEqual({ error: 'unknown_usercode' })
    expect(scenarios.list()).toEqual([])
  }

  beforeEach(() => {
    transport = new TransportFaultService(DEFAULT_MAX_HOLD_MS)
    cancel = vi.spyOn(transport, 'cancel').mockImplementation(() => undefined)
    stores = { resetAll: vi.fn(), reset: vi.fn() }
    scenarios = new ScenarioRepository()
    log = new RequestLogRepository()
    const catalog = {
      has: (name: string) => ['token', 'device_authorization', 'barcodes'].includes(name),
      names: () => ['discovery', 'token'],
    } as unknown as RouteCatalogService
    const deviceCodes = new InMemoryDeviceCodeStore()
    service = new ScenariosService(
      scenarios,
      log,
      catalog,
      new ClientResolverService(new InMemoryClientStore(), deviceCodes),
      deviceCodes,
      stores as unknown as StoreResetService,
      transport
    )
  })

  describe('the body and the route', () => {
    it.each([
      ['a string body', 'text', NOT_A_BODY],
      ['an array body', [], NOT_A_BODY],
      ['a null body', null, NOT_A_BODY],
      ['a missing body', undefined, NOT_A_BODY],
      ['a Buffer body', Buffer.from('{}'), NOT_A_BODY],
      ['an unknown field', { ...valid, extra: 1 }, 'unknown field: extra'],
      ['an unknown field with an empty name', { '': 1 }, 'unknown field: '],
      ['a missing route', { client_id: 'a', fault, lifetime: 'once' }, 'route must be a non-empty string'],
      ['an empty route', { ...valid, route: '' }, 'route must be a non-empty string'],
      ['a numeric route', { ...valid, route: 5 }, 'route must be a non-empty string'],
      ['an unknown route', { ...valid, route: 'tokne' }, 'unknown route: tokne (known: discovery, token)'],
    ])('rejects %s', (_name, body, description) => {
      expectBadPut(body, description)
    })

    it('rejects a query string on PUT before it reads the body', () => {
      expectBad(() => service.set({ a: '1' }, 'text'), 'PUT takes its target in the body, not the query string')
      expect(scenarios.list()).toEqual([])
    })
  })

  describe('the target', () => {
    it.each([
      ['no target', { route: 'token', fault, lifetime: 'once' }, 'give exactly one of client_id, usercode, global'],
      ['two targets', { ...valid, global: true }, 'give exactly one of client_id, usercode, global'],
      ['global: false', { route: 'token', global: false, fault, lifetime: 'once' }, 'global accepts only true'],
      ['global: "true"', { route: 'token', global: 'true', fault, lifetime: 'once' }, 'global accepts only true'],
      ['an empty client_id', { ...valid, client_id: '' }, 'client_id must be a non-empty string'],
      [
        'a numeric usercode',
        { route: 'token', usercode: 5, fault, lifetime: 'once' },
        'usercode must be a non-empty string',
      ],
    ])('rejects %s', (_name, body, description) => {
      expectBadPut(body, description)
    })

    it('answers 404 unknown_usercode for a usercode no device code carries', () => {
      expectUnknownUsercode({ route: 'token', usercode: 'NOPE', fault, lifetime: 'once' })
    })
  })

  describe('the shape', () => {
    it.each([
      ['fault with a sequence', { route: 'token', client_id: 'a', fault, sequence: ['pass'] }],
      ['fault with an empty sequence', { route: 'token', client_id: 'a', fault, sequence: [] }],
      ['lifetime with a sequence', { route: 'token', client_id: 'a', lifetime: 'once', sequence: ['pass'] }],
      ['neither fault, lifetime nor sequence', { route: 'token', client_id: 'a' }],
    ])('rejects %s', (_name, body) => {
      expectBadPut(body, 'give either fault with lifetime, or sequence')
    })

    it.each([
      ['a fault without a lifetime', { route: 'token', client_id: 'a', fault }],
      ['a lifetime without a fault', { route: 'token', client_id: 'a', lifetime: 'once' }],
    ])('rejects %s', (_name, body) => {
      expectBadPut(body, 'fault and lifetime go together')
    })

    it.each([
      ['an empty sequence', []],
      ['a 101-step sequence', Array<unknown>(101).fill('pass')],
      ['a sequence that is not an array', 'pass'],
      ['a sequence that is null', null],
    ])('rejects %s', (_name, sequence) => {
      expectBadPut({ route: 'token', client_id: 'a', sequence }, 'sequence must have 1 to 100 steps')
    })

    it('accepts a 100-step sequence', () => {
      const view = service.set({}, { route: 'token', client_id: 'a', sequence: Array<unknown>(100).fill(fault) })
      expect(view.remaining).toBe(100)
    })
  })

  describe('the lifetime', () => {
    it.each([
      ['an unknown word', 'forever'],
      ['null', null],
      ['calls of 0', { calls: 0 }],
      ['calls of 1.5', { calls: 1.5 }],
      ['calls of 1001', { calls: 1001 }],
      ['calls as a string', { calls: '2' }],
      ['an empty object', {}],
      ['an extra key', { calls: 2, extra: 1 }],
      ['an empty-named key', { calls: 2, '': 1 }],
      ['an array', [1]],
    ])('rejects %s', (_name, lifetime) => {
      expectBadPut({ ...valid, lifetime }, LIFETIME)
    })

    it('answers calls of 3 with three steps of the same fault', () => {
      const view = service.set({}, { ...valid, lifetime: { calls: 3 } })
      const applied = [1, 2, 3, 4].map(() => service.apply('token', request).fault)
      expect(view).toMatchObject({ lifetime: { calls: 3 }, remaining: 3 })
      expect(applied).toEqual([
        { status: 503, headers: {} },
        { status: 503, headers: {} },
        { status: 503, headers: {} },
        undefined,
      ])
    })

    it.each([1, 1000])('accepts calls of %i', (calls) => {
      expect(service.set({}, { ...valid, lifetime: { calls } }).remaining).toBe(calls)
    })
  })

  describe('a response fault', () => {
    const faultCases: [string, unknown, string][] = [
      ['a number', 5, 'a fault must be an object or a catalogue name'],
      ['null', null, 'a fault must be an object or a catalogue name'],
      ['an array', [], 'a fault must be an object or a catalogue name'],
      ['an unknown field', { status: 503, delay: 1 }, 'unknown fault field: delay'],
      ['an unknown field with an empty name', { status: 503, '': 1 }, 'unknown fault field: '],
      ['no status', {}, 'fault status must be an integer from 200 to 599'],
      ['status 199', { status: 199 }, 'fault status must be an integer from 200 to 599'],
      ['status 600', { status: 600 }, 'fault status must be an integer from 200 to 599'],
      ['a fractional status', { status: 503.5 }, 'fault status must be an integer from 200 to 599'],
      ['a string status', { status: '503' }, 'fault status must be an integer from 200 to 599'],
      ['a body on 204', { status: 204, body: {} }, 'a 204 response cannot carry a body'],
      ['a body on 205', { status: 205, body: 'x' }, 'a 205 response cannot carry a body'],
      ['a null body on 304', { status: 304, body: null }, 'a 304 response cannot carry a body'],
      ['date_skew_minutes of 0', { status: 401, date_skew_minutes: 0 }, `date_skew_minutes must be ${SKEW_RANGE}`],
      [
        'date_skew_minutes of 1441',
        { status: 401, date_skew_minutes: 1441 },
        `date_skew_minutes must be ${SKEW_RANGE}`,
      ],
      ['date_skew_minutes of 1.5', { status: 401, date_skew_minutes: 1.5 }, `date_skew_minutes must be ${SKEW_RANGE}`],
      [
        'date_skew_minutes as a string',
        { status: 401, date_skew_minutes: '6' },
        `date_skew_minutes must be ${SKEW_RANGE}`,
      ],
      ['headers as a string', { status: 503, headers: 'x' }, 'fault headers must be an object'],
      ['headers as an array', { status: 503, headers: [] }, 'fault headers must be an object'],
      ['null headers', { status: 503, headers: null }, 'fault headers must be an object'],
    ]

    it.each(faultCases)('rejects %s as a fault', (_name, value, description) => {
      expectBadPut(withFault(value), description)
    })

    it.each(faultCases)('rejects %s as a sequence step', (_name, value, description) => {
      expectBadPut(withStep(value), description)
    })

    it.each([199, 600])('answers the same 400 for status %i after a good first step', (status) => {
      expectBadPut(
        { route: 'token', client_id: 'a', sequence: ['pass', { status }] },
        'fault status must be an integer from 200 to 599'
      )
    })

    it.each([200, 599])('accepts status %i', (status) => {
      expect(service.set({}, withFault({ status })).fault).toStrictEqual({ status })
    })

    it('echoes a fault sent as headers, date_skew_minutes, body, status in the public view order', () => {
      const view = service.set({}, withFault({ headers: { 'X-A': '1' }, date_skew_minutes: 6, body: 'x', status: 401 }))
      expect(JSON.stringify(view.fault)).toBe('{"status":401,"body":"x","date_skew_minutes":6,"headers":{"X-A":"1"}}')
    })

    it('hands the interceptor the fault with status, body, headers, date_skew_minutes in that order', () => {
      service.set({}, withFault({ headers: { 'X-A': '1' }, date_skew_minutes: 6, body: 'x', status: 401 }))
      expect(JSON.stringify(service.apply('token', request).fault)).toBe(
        '{"status":401,"body":"x","headers":{"X-A":"1"},"date_skew_minutes":6}'
      )
    })
  })

  describe('headers', () => {
    it.each([
      'Date',
      'Content-Length',
      'Transfer-Encoding',
      'Connection',
      'Keep-Alive',
      'Upgrade',
      'Trailer',
      'TE',
      'date',
    ])('refuses %s', (name) => {
      expectBadPut(withHeaders({ [name]: '1' }), `header ${name} cannot be set by a scenario`)
    })

    it('refuses a forbidden header whatever its value type', () => {
      expectBadPut(withHeaders({ Date: true }), 'header Date cannot be set by a scenario')
    })

    it.each([
      ['a boolean', true],
      ['null', null],
      ['an object', {}],
      ['Infinity', Infinity],
      ['NaN', NaN],
    ])('refuses %s as a value', (_name, value) => {
      expectBadPut(withHeaders({ 'X-A': value }), HEADER_TYPE)
    })

    it.each([
      ['a name with a space', { 'Retry After': '1' }, 'header Retry After is not a valid HTTP header'],
      ['a CRLF value', { 'X-A': 'a\r\nb: c' }, 'header X-A is not a valid HTTP header'],
      ['an empty name', { '': '1' }, 'header  is not a valid HTTP header'],
    ])('refuses %s', (_name, headers, description) => {
      expectBadPut(withHeaders(headers), description)
    })

    it('refuses a header given twice in another case', () => {
      expectBadPut(withHeaders({ 'X-A': '1', 'x-a': '2' }), 'header x-a is given twice')
    })

    it('accepts numbers and stores every value as a string', () => {
      expect(service.set({}, withHeaders({ 'X-N': 7, 'X-Z': 0 })).fault?.headers).toEqual({ 'X-N': '7', 'X-Z': '0' })
    })

    it('accepts an own __proto__ header and leaves it out of the view', () => {
      const body = JSON.parse(
        '{"route":"token","client_id":"a","fault":{"status":503,"headers":{"__proto__":"x","X-A":"1"}},"lifetime":"once"}'
      ) as unknown
      const headers = service.set({}, body).fault?.headers
      expect(headers).toEqual({ 'X-A': '1' })
      expect(Object.hasOwn(headers ?? {}, '__proto__')).toBe(false)
    })
  })

  describe('a kind fault', () => {
    it.each([
      ['an array', ['drop']],
      ['null', null],
      ['a number', 5],
      ['an object', {}],
    ])('rejects a kind that is %s', (_name, kind) => {
      const description = `fault kind must be a string (known: ${KNOWN_KINDS})`
      expectBadPut(withFault({ kind }), description)
      expectBadPut(withStep({ kind }), description)
    })

    it.each(['melt', 'constructor', '__proto__', ''])('rejects the unknown kind %j', (kind) => {
      expectBadPut(withFault({ kind }), `unknown fault kind: ${kind} (known: ${KNOWN_KINDS})`)
    })

    it.each([
      ['drop with a status', { kind: 'drop', status: 503 }, 'unknown drop fault field: status'],
      ['drop with an empty-named key', { kind: 'drop', '': 1 }, 'unknown drop fault field: '],
      ['hang with a body', { kind: 'hang', body: 'x' }, 'unknown hang fault field: body'],
      ['hang with ms', { kind: 'hang', ms: 5 }, 'unknown hang fault field: ms'],
      ['no_date with an extra key', { kind: 'no_date', extra: 1 }, 'unknown no_date fault field: extra'],
      ['date_skew with ms', { kind: 'date_skew', minutes: 5, ms: 1 }, 'unknown date_skew fault field: ms'],
      ['latency with minutes', { kind: 'latency', ms: 5, minutes: 1 }, 'unknown latency fault field: minutes'],
    ])('rejects %s', (_name, value, description) => {
      expectBadPut(withFault(value), description)
    })

    it.each([
      ['no minutes', {}],
      ['minutes of 0', { minutes: 0 }],
      ['minutes of 1441', { minutes: 1441 }],
      ['minutes of -1441', { minutes: -1441 }],
      ['minutes of 1.5', { minutes: 1.5 }],
      ['minutes as a string', { minutes: '6' }],
    ])('rejects date_skew with %s', (_name, extra) => {
      expectBadPut(withFault({ kind: 'date_skew', ...extra }), `date_skew minutes must be ${SKEW_RANGE}`)
    })

    it.each([
      ['no ms', {}],
      ['ms of 0', { ms: 0 }],
      ['ms of 1.5', { ms: 1.5 }],
      ['ms as a string', { ms: '5' }],
      ['ms above the cap', { ms: DEFAULT_MAX_HOLD_MS + 1 }],
    ])('rejects latency with %s', (_name, extra) => {
      expectBadPut(
        withFault({ kind: 'latency', ...extra }),
        `latency ms must be an integer from 1 to ${DEFAULT_MAX_HOLD_MS}`
      )
    })

    it('passes the crypto parser its own refusal through as a 400', () => {
      expectBadPut(withFault({ kind: 'jwe_bad_tag', status: 503 }), 'unknown jwe_bad_tag fault field: status')
      expectBadPut(withFault({ kind: 'jwks_other_key' }), 'fault jwks_other_key is not for route token (routes: jwks)')
      expectBadPut(withFault({ kind: 'claims' }), 'claims needs at least one edit in set, remove or exp_in')
    })

    it('reads the latency cap from the transport service', () => {
      transport = new TransportFaultService(50)
      service = new ScenariosService(
        scenarios,
        log,
        { has: () => true, names: () => [] } as unknown as RouteCatalogService,
        new ClientResolverService(new InMemoryClientStore(), new InMemoryDeviceCodeStore()),
        new InMemoryDeviceCodeStore(),
        stores as unknown as StoreResetService,
        transport
      )
      expectBadPut(withFault({ kind: 'latency', ms: 51 }), 'latency ms must be an integer from 1 to 50')
      expect(service.set({}, withFault({ kind: 'latency', ms: 50 })).fault).toStrictEqual({ kind: 'latency', ms: 50 })
    })
  })

  describe('a patch fault', () => {
    const PATCH_ROUTE_ERROR =
      'fault patch is not for route token (routes: barcodes, device_authorization, evidence_verification_submit)'
    const patch = { kind: 'patch', merge: { expires_in: 60 } }

    it('refuses a route whose response is not a plain JSON object, as a fault and as a step', () => {
      expectBadPut(withFault(patch), PATCH_ROUTE_ERROR)
      expectBadPut(withStep(patch), PATCH_ROUTE_ERROR)
    })

    it.each([
      ['missing', undefined],
      ['null', null],
      ['an array', [1]],
      ['a string', 'x'],
      ['a number', 5],
    ])('refuses a merge that is %s', (_name, merge) => {
      expectBadPut(patchOn('device_authorization', { kind: 'patch', merge }), 'patch merge must be an object')
    })

    it('refuses a field other than kind and merge', () => {
      expectBadPut(
        patchOn('device_authorization', { kind: 'patch', merge: { a: 1 }, status: 200 }),
        'unknown patch fault field: status'
      )
    })

    it.each(['device_authorization', 'barcodes'])('accepts a merge on %s and echoes it exactly', (route) => {
      const merge = { expires_in: 60, nested: { a: [1, null] } }
      expect(service.set({}, patchOn(route, { kind: 'patch', merge })).fault).toStrictEqual({ kind: 'patch', merge })
    })

    it('accepts an empty merge as a no-op', () => {
      expect(service.set({}, patchOn('device_authorization', { kind: 'patch', merge: {} })).fault).toStrictEqual({
        kind: 'patch',
        merge: {},
      })
    })
  })

  describe('a catalogue name', () => {
    it('answers the unknown name with the names valid for the route', () => {
      expectBadPut(withFault('tokne'), UNKNOWN_TOKEN_FAULT)
      expectBadPut(withStep('tokne'), UNKNOWN_TOKEN_FAULT)
    })

    it('answers a name for another route with that name and its routes', () => {
      const description = 'fault card_expired is not for route token (routes: device_authorization)'
      expectBadPut(withFault('card_expired'), description)
      expectBadPut(withStep('card_expired'), description)
    })
  })

  describe('check order', () => {
    it.each([
      ['an unknown field before a bad route', { route: '', extra: 1 }, 'unknown field: extra'],
      ['a bad route before a bad target', { route: 'tokne' }, 'unknown route: tokne (known: discovery, token)'],
      [
        'a bad route before a bad fault',
        { route: 'tokne', client_id: 'a', fault: 5 },
        'unknown route: tokne (known: discovery, token)',
      ],
      [
        'a bad target before a bad shape',
        { route: 'token', fault, sequence: [] },
        'give exactly one of client_id, usercode, global',
      ],
      [
        'a bad target before a bad fault',
        { route: 'token', global: false, fault: 5, lifetime: 'forever' },
        'global accepts only true',
      ],
      [
        'a bad shape before a bad sequence',
        { route: 'token', client_id: 'a', fault, sequence: [] },
        'give either fault with lifetime, or sequence',
      ],
      [
        'a bad shape before a bad fault',
        { route: 'token', client_id: 'a', fault: 5, sequence: [] },
        'give either fault with lifetime, or sequence',
      ],
      [
        'a bad fault before a bad lifetime',
        { ...valid, fault: 5, lifetime: 'forever' },
        'a fault must be an object or a catalogue name',
      ],
      [
        'the first bad sequence step',
        { route: 'token', client_id: 'a', sequence: [5, { status: 199 }] },
        'a fault must be an object or a catalogue name',
      ],
      [
        'the later bad sequence step',
        { route: 'token', client_id: 'a', sequence: [{ status: 199 }, 5] },
        'fault status must be an integer from 200 to 599',
      ],
    ])('answers %s', (_name, body, description) => {
      expectBadPut(body, description)
    })

    it.each([
      ['a bad fault', { route: 'token', usercode: 'NOPE', fault: 5, lifetime: 'once' }],
      ['a bad lifetime', { route: 'token', usercode: 'NOPE', fault, lifetime: 'forever' }],
      ['a missing lifetime', { route: 'token', usercode: 'NOPE', fault }],
      ['a bad sequence', { route: 'token', usercode: 'NOPE', sequence: [] }],
    ])('answers an unknown usercode before %s', (_name, body) => {
      expectUnknownUsercode(body)
    })

    it.each([
      ['an unknown field before the status', { status: 199, delay: 1 }, 'unknown fault field: delay'],
      [
        'the status before the headers',
        { status: 199, headers: 'x' },
        'fault status must be an integer from 200 to 599',
      ],
      [
        'a bodyless status before the headers',
        { status: 204, body: null, headers: { 'X-A': true } },
        'a 204 response cannot carry a body',
      ],
      [
        'the headers before date_skew_minutes',
        { status: 503, headers: 'x', date_skew_minutes: 0 },
        'fault headers must be an object',
      ],
      ['a kind before the unknown fields', { kind: 'drop', delay: 1 }, 'unknown drop fault field: delay'],
      ['a kind before the status', { kind: 'melt', status: 199 }, `unknown fault kind: melt (known: ${KNOWN_KINDS})`],
      [
        'a bad kind type before an unknown field',
        { kind: 5, extra: 1 },
        `fault kind must be a string (known: ${KNOWN_KINDS})`,
      ],
      [
        'an unknown field before date_skew minutes',
        { kind: 'date_skew', minutes: 0, extra: 1 },
        'unknown date_skew fault field: extra',
      ],
      [
        'an unknown field before latency ms',
        { kind: 'latency', ms: 0, extra: 1 },
        'unknown latency fault field: extra',
      ],
    ])('answers %s', (_name, value, description) => {
      expectBadPut(withFault(value), description)
    })

    it.each([
      ['a forbidden header before its type', { Date: true }, 'header Date cannot be set by a scenario'],
      ['a duplicate before its type', { 'X-A': '1', 'x-a': true }, 'header x-a is given twice'],
      ['a type before its validity', { 'X A': true }, 'header X A must be a string or a number'],
      ['the first bad header, a type', { 'X-A': true, 'X-B': 'a\r\nb' }, HEADER_TYPE],
      ['the first bad header, a value', { 'X-B': 'a\r\nb', 'X-A': true }, 'header X-B is not a valid HTTP header'],
      ['the first bad header, a type before a forbidden one', { 'X-A': true, Date: '1' }, HEADER_TYPE],
      [
        'the first bad header, a forbidden one before a type',
        { Date: '1', 'X-A': true },
        'header Date cannot be set by a scenario',
      ],
    ])('answers %s', (_name, headers, description) => {
      expectBadPut(withHeaders(headers), description)
    })
  })

  describe('selectors', () => {
    const everyMethod: [string, (query: unknown) => unknown][] = [
      ['list', (query) => service.list(query)],
      ['clear', (query) => service.clear(query)],
      ['reset', (query) => service.reset(query, {})],
      ['requests', (query) => service.requests(query)],
    ]

    it.each(everyMethod)('%s refuses a query it cannot read', (_name, call) => {
      for (const query of ['x', [], null, undefined]) {
        expectBad(() => call(query), 'the query string is not readable')
      }
    })

    it.each(everyMethod)('%s refuses an unknown parameter, and an empty-named one', (_name, call) => {
      expectBad(() => call({ bogus: '1' }), 'unknown query parameter: bogus')
      expectBad(() => call({ '': 'x' }), 'unknown query parameter: ')
      expectBad(() => call({ client_id: 'a', bogus: '1' }), 'unknown query parameter: bogus')
    })

    it.each([
      [
        'list',
        (query: unknown) => service.list(query),
        { client_id: 'a', global: 'true' },
        'client_id, usercode, global',
      ],
      [
        'clear',
        (query: unknown) => service.clear(query),
        { client_id: 'a', global: 'true' },
        'client_id, usercode, global',
      ],
      ['reset', (query: unknown) => service.reset(query, {}), { client_id: 'a', usercode: 'x' }, 'client_id, usercode'],
      [
        'requests',
        (query: unknown) => service.requests(query),
        { client_id: 'a', usercode: 'x' },
        'client_id, usercode, unattributed',
      ],
    ])('%s refuses two selectors, naming the ones it takes', (_name, call, query, allowed) => {
      expectBad(() => call(query), `give one of ${allowed}`)
    })

    it('names the allowed selectors when a required one is missing', () => {
      expectBad(() => service.clear({}), 'give one of client_id, usercode, global')
      expectBad(() => service.requests({}), 'give one of client_id, usercode, unattributed')
    })

    it('refuses two selectors before it reads their values', () => {
      expectBad(() => service.clear({ client_id: '', usercode: 'x' }), 'give one of client_id, usercode, global')
    })

    it.each([
      ['an empty value', { client_id: '' }],
      ['a repeated key', { client_id: ['a', 'b'] }],
      ['a non-string value', { client_id: 5 }],
    ])('refuses %s', (_name, query) => {
      expectBad(() => service.clear(query), 'client_id must be a single non-empty value')
    })

    it.each([
      ['global', { global: 'false' }],
      ['global', { global: '1' }],
    ])('refuses %s other than true', (name, query) => {
      expectBad(() => service.list(query), `${name} accepts only true`)
    })

    it('reads the value before it checks for true', () => {
      expectBad(() => service.list({ global: '' }), 'global must be a single non-empty value')
      expectBad(() => service.requests({ unattributed: ['true'] }), 'unattributed must be a single non-empty value')
    })

    it('refuses unattributed other than true on requests', () => {
      expectBad(() => service.requests({ unattributed: 'false' }), 'unattributed accepts only true')
    })

    it('answers an unknown usercode with 404 on list, clear, reset and requests', () => {
      for (const run of [
        () => service.list({ usercode: 'NOPE' }),
        () => service.clear({ usercode: 'NOPE' }),
        () => service.reset({ usercode: 'NOPE' }, {}),
        () => service.requests({ usercode: 'NOPE' }),
      ]) {
        expect(rejection(run)).toBeInstanceOf(NotFoundException)
      }
    })

    it('refuses a body on reset before it reads the query', () => {
      const description = 'reset takes its target in the query string, not a body'
      expectBad(() => service.reset({}, { 'content-length': '5' }), description)
      expectBad(() => service.reset({ bogus: '1' }, { 'content-length': '5' }), description)
      expectBad(() => service.reset({}, { 'transfer-encoding': 'chunked' }), description)
    })

    it('refuses an empty-named reset parameter before it cancels, resets or clears anything', () => {
      service.set({}, valid)
      service.openLogEntry('a', { time: 't', method: 'POST', route: 'token', path: '/token', scenario: null })

      expectBad(() => service.reset({ '': 'x' }, {}), 'unknown query parameter: ')
      expect(scenarios.list()).toHaveLength(1)
      expect(service.requests({ client_id: 'a' }).requests).toHaveLength(1)
      expect([cancel, stores.reset, stores.resetAll].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0])
    })
  })
})
