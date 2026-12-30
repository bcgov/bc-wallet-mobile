import { readFileSync } from 'node:fs'

import { IasRoute } from '../../common/route-name/route-name.decorator.js'
import { VERSIONS } from '../cardtap/services/cardtap.service.js'
import { entriesFor, FAULT_CATALOGUE } from './fault-catalogue.js'

type Expected = {
  routes: string[] | 'any'
  status: number
  body: unknown
  headers?: Record<string, string>
  date_skew_minutes?: number
}

const DEVICE_AUTHORIZATION = ['device_authorization']
const CLIENT_METADATA = ['client_metadata']
const TOKEN = ['token']
const REGISTRATION = ['register', 'register_update']
const LOGIN_REJECTED = [...DEVICE_AUTHORIZATION, ...CLIENT_METADATA]
const LOGIN_ASSERTION = ['login_assertion']
const CARDTAP_STATUS = ['cardtap_status']

const oauth = (error: string, error_description: string | null) => ({ error, error_description })
const card = (code: string): Expected => ({
  routes: DEVICE_AUTHORIZATION,
  status: 400,
  body: oauth('invalid_request', code),
})
const synthetic = (
  name: string,
  routes: Expected['routes'],
  status = 400,
  headers?: Record<string, string>
): Expected => ({
  routes,
  status,
  body: oauth(name, `Fault catalogue entry: ${name}`),
  ...(headers ? { headers } : {}),
})
const token = (error: string, description: string, status = 400): Expected => ({
  routes: TOKEN,
  status,
  body: oauth(error, description),
})

// Written out again rather than read from the catalogue.
const PAGE_503 = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>503 - Service Unavailable</title>
</head>
<body>
The server is currently unavailable. Try again later.
</body>
</html>`
const PAGE_429 = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>429 - Too Many Requests</title>
</head>
<body>
Too many requests. Try again later.
</body>
</html>`

const EXPECTED: Record<string, Expected> = {
  outage: {
    routes: CARDTAP_STATUS,
    status: 200,
    body: {
      ...VERSIONS,
      service: 'IAS',
      status: 'unavailable',
      statusMessage: 'NOT PRODUCTION. Synthetic outage set by the BCSC IAS fake.',
      contactLink: 'https://idsit.gov.bc.ca/static/help/contact-us.html',
    },
  },
  invalid_parameter: card('invalid_parameter'),
  card_not_found: card('card_not_found'),
  card_expired: card('card_expired'),
  card_inactive: card('card_inactive'),
  card_replaced: card('card_replaced'),
  card_cancelled: card('card_cancelled'),
  card_renewed: card('card_renewed'),
  card_problem: card('card_problem'),
  additional_card: card('additional_card'),
  under_minimum_age: card('under_minimum_age'),
  over_maximum_age: card('over_maximum_age'),
  too_many_mobile_cards: card('too_many_mobile_cards'),
  invalid_registration_request: {
    routes: DEVICE_AUTHORIZATION,
    status: 400,
    body: oauth('invalid_registration_request', 'Cannot complete registration, client is in invalid state'),
  },
  birthdate_lockout: {
    routes: DEVICE_AUTHORIZATION,
    status: 503,
    body: PAGE_503,
    headers: { 'Retry-After': '600', 'Content-Type': 'text/html' },
  },
  login_rejected_400: synthetic('login_rejected_400', LOGIN_REJECTED, 400),
  login_rejected_401: synthetic('login_rejected_401', LOGIN_REJECTED, 401),
  login_rejected_403: synthetic('login_rejected_403', LOGIN_REJECTED, 403),

  authorization_pending: token('authorization_pending', 'Authorization pending for code fault-catalogue'),
  verify_not_complete: synthetic('verify_not_complete', TOKEN),
  already_verified: synthetic('already_verified', TOKEN),
  user_input_expired_verify_request: synthetic('user_input_expired_verify_request', TOKEN),
  no_tokens_returned: synthetic('no_tokens_returned', TOKEN),
  invalid_token: token('invalid_token', 'Invalid refresh token: fault-catalogue', 401),
  client_not_found: token('unauthorized', 'Could not find client: fault-catalogue', 401),
  refresh_token_not_owned: token('invalid_client', 'Client does not own the presented refresh token', 401),
  assertion_issued_in_future: token('unauthorized', 'Assertion Token was issued in the future: fault-catalogue', 401),
  assertion_expired_clock_skew: {
    ...token('unauthorized', 'Assertion Token is expired: fault-catalogue', 401),
    date_skew_minutes: 10,
  },
  bad_client_assertion: token('unauthorized', 'Signature did not validate for presented JWT authentication.', 401),

  invalid_client_metadata: {
    routes: REGISTRATION,
    status: 400,
    body: oauth('invalid_client_metadata', 'Unsupported OS/App version.'),
  },
  unsupported_os_version: {
    routes: REGISTRATION,
    status: 400,
    body: oauth('invalid_client_metadata', 'Unsupported OS version. [OS=iOS, Version=12.0]'),
  },

  pairing_unsupported_os: { routes: LOGIN_ASSERTION, status: 401, body: { errorMessage: 'unsupported OS' } },
  invalid_pairing_code: synthetic('invalid_pairing_code', LOGIN_ASSERTION),
  login_remembered_device_invalid_pairing_code: synthetic(
    'login_remembered_device_invalid_pairing_code',
    LOGIN_ASSERTION
  ),
  login_same_device_invalid_pairing_code: synthetic('login_same_device_invalid_pairing_code', LOGIN_ASSERTION),
  login_server_error: synthetic('login_server_error', LOGIN_ASSERTION),
  login_parse_uri: synthetic('login_parse_uri', LOGIN_ASSERTION),

  too_many_attempts: synthetic('too_many_attempts', 'any'),
  err_299_keys_out_of_sync: synthetic('err_299_keys_out_of_sync', 'any'),
  err_300_empty_response: synthetic('err_300_empty_response', 'any'),
  rate_limited: {
    routes: 'any',
    status: 429,
    body: PAGE_429,
    headers: { 'Retry-After': '60', 'Content-Type': 'text/html' },
  },

  slow_down: synthetic('slow_down', TOKEN),
  invalid_grant: token('invalid_grant', 'Invalid device code: fault-catalogue'),
  expired_token: token('expired_token', 'Device code has expired fault-catalogue'),
  error_without_description: { routes: 'any', status: 400, body: { error: 'invalid_scope', error_description: null } },
}

const CARD_ERRORS = [
  'invalid_parameter',
  'card_not_found',
  'card_expired',
  'card_inactive',
  'card_replaced',
  'card_cancelled',
  'card_renewed',
  'card_problem',
  'additional_card',
  'under_minimum_age',
  'over_maximum_age',
  'too_many_mobile_cards',
]

// The keys of the app's cardErrorMap then DEVICE_AUTHORIZATION_ERROR_MAP (useAuthorizationService.tsx), in the order
// handleAuthorizationError tries them; each is a substring test on the description.
const APP_CARD_CODES_IN_ORDER = [
  'card_not_found',
  'invalid_parameter',
  'card_inactive',
  'card_replaced',
  'card_cancelled',
  'card_renewed',
  'card_problem',
  'additional_card',
  'card_expired',
  'under_minimum_age',
  'over_maximum_age',
  'too_many_mobile_cards',
]

// The `AppEventCode` values that `clientErrorPolicies.ts` (app/src/bcsc-theme/api/) refers
// to, with the card codes of `useAuthorizationService.tsx` and `authorization_pending` of `useTokenService.tsx`.
const APP_HANDLED_CODES = [
  ...CARD_ERRORS,
  'authorization_pending',
  'add_card_dynamic_registration',
  'add_card_incorrect_os',
  'add_card_provider',
  'add_card_server_configuration',
  'add_card_terms_of_use',
  'already_verified',
  'android_app_update_required',
  'clock_skew_error',
  'conflict',
  'err_206_missing_or_null_values_in_json_response',
  'err_207_unable_to_sign_claims_set',
  'err_208_unexpected_network_call_exception',
  'err_209_bad_request',
  'err_210_unauthorized',
  'err_211_server_outage',
  'err_212_retry_later',
  'err_213_failed_creating_client_registration',
  'err_299_keys_out_of_sync',
  'err_300_empty_response',
  'err_400_failed_to_retrieve_string_resource',
  'err_500_invalid_url',
  'invalid_registration_request',
  'forbidden',
  'invalid_client_metadata',
  'invalid_pairing_code',
  'invalid_token',
  'ios_app_update_required',
  'login_parse_uri',
  'login_rejected_400',
  'login_rejected_401',
  'login_rejected_403',
  'login_remembered_device_invalid_pairing_code',
  'login_same_device_invalid_pairing_code',
  'login_server_error',
  'no_tokens_returned',
  'not_found',
  'server_error',
  'server_timeout',
  'too_many_attempts',
  'unsecured_network',
  'user_input_expired_verify_request',
  'verify_not_complete',
]

const faultOf = (name: string) => {
  const found = FAULT_CATALOGUE.get(name)
  if (!found) throw new Error(`no catalogue entry ${name}`)
  return found.fault
}

const bodyOf = (name: string) => faultOf(name).body as Record<string, unknown>

// Mirrors the app's formatIasAxiosResponseError (utils/axios-error-utils.ts): the code is `error`, and only when
// `error` and `error_description` are both strings.
const iasCode = (name: string): string | undefined => {
  const body = faultOf(name).body as { error?: unknown; error_description?: unknown } | string | undefined
  if (typeof body !== 'object') return undefined
  return typeof body.error === 'string' && typeof body.error_description === 'string' ? body.error : undefined
}
const description = (name: string): string => bodyOf(name).error_description as string

const headerOf = (name: string, header: string) => {
  const entries = Object.entries(faultOf(name).headers ?? {})
  return entries.find(([key]) => key.toLowerCase() === header.toLowerCase())?.[1]
}

describe('FAULT_CATALOGUE', () => {
  it('holds every expected name and no other', () => {
    expect([...FAULT_CATALOGUE.keys()].sort()).toEqual(Object.keys(EXPECTED).sort())
  })

  it.each(Object.entries(EXPECTED))('%s has the expected routes, status, body and headers', (name, expected) => {
    const found = FAULT_CATALOGUE.get(name)
    expect(found?.routes).toEqual(expected.routes)
    expect(found?.fault.status).toBe(expected.status)
    expect(found?.fault.body).toEqual(expected.body)
    expect(found?.fault.headers).toEqual(expected.headers)
    expect(found?.fault.date_skew_minutes).toBe(expected.date_skew_minutes)
  })

  it('reserves only "pass" and uses real routes', () => {
    expect(FAULT_CATALOGUE.has('pass')).toBe(false)
    const routes = new Set<string>(Object.values(IasRoute))
    for (const { routes: allowed } of FAULT_CATALOGUE.values()) {
      if (allowed === 'any') continue
      expect(allowed.length).toBeGreaterThan(0)
      for (const route of allowed) expect(routes.has(route)).toBe(true)
    }
  })

  describe('device authorization', () => {
    it.each(CARD_ERRORS)('%s is an invalid_request the app finds by its description', (name) => {
      expect(faultOf(name).status).toBe(400)
      expect(iasCode(name)).toBe('invalid_request')
      expect(description(name)).toContain(name)
      expect(APP_CARD_CODES_IN_ORDER.find((code) => description(name).includes(code))).toBe(name)
    })

    it('answers invalid_registration_request with the code as `error` and the text the app matches', () => {
      expect(iasCode('invalid_registration_request')).toBe('invalid_registration_request')
      expect(description('invalid_registration_request')).toContain('client is in invalid')
    })

    it('answers the lockout with a 503 and delay-seconds Retry-After, and no error code', () => {
      expect(faultOf('birthdate_lockout').status).toBe(503)
      expect(iasCode('birthdate_lockout')).toBeUndefined()
      expect(headerOf('birthdate_lockout', 'Retry-After')).toMatch(/^\d+$/)
    })

    it.each([400, 401, 403])('login_rejected_%i has that status and its name as the code', (status) => {
      const name = `login_rejected_${status}`
      expect(faultOf(name).status).toBe(status)
      expect(iasCode(name)).toBe(name)
    })
  })

  describe('token', () => {
    it.each([
      'authorization_pending',
      'verify_not_complete',
      'already_verified',
      'user_input_expired_verify_request',
      'no_tokens_returned',
      'invalid_token',
    ])('%s has its name as the code', (name) => {
      expect(iasCode(name)).toBe(name)
    })

    it.each([
      ['client_not_found', 'Could not find client'],
      ['refresh_token_not_owned', 'Client does not own the presented refresh token'],
    ])('%s is a 401 the app reads as an unusable client id', (name, message) => {
      expect(faultOf(name).status).toBe(401)
      expect(description(name).startsWith(message)).toBe(true)
    })
  })

  describe('client assertion 401s', () => {
    // Mirrors the app's isAssertionClockSkew (utils/axios-error-utils.ts:25-63): `Date` is the response's own.
    const FIVE_MINUTES_MS = 5 * 60 * 1000
    const isClockSkew = (status: number, text: string, date: string | undefined): boolean => {
      const inSync = (header: string | undefined) => {
        const serverTime = Date.parse(header ?? '')
        return !Number.isNaN(serverTime) && Math.abs(serverTime - Date.now()) < FIVE_MINUTES_MS
      }
      return (
        status === 401 &&
        (text.startsWith('Assertion Token was issued in the future') ||
          (text.startsWith('Assertion Token is expired') && !inSync(date)))
      )
    }
    const classified = (name: string, date?: string) => isClockSkew(faultOf(name).status, description(name), date)
    const SKEWED = new Date(Date.now() + 10 * 60_000).toUTCString()
    const CURRENT = new Date().toUTCString()

    it.each(['assertion_issued_in_future', 'assertion_expired_clock_skew', 'bad_client_assertion'])(
      '%s is a 401 unauthorized',
      (name) => {
        expect(faultOf(name).status).toBe(401)
        expect(iasCode(name)).toBe('unauthorized')
      }
    )

    it('sends the issued-in-the-future 401 with any Date, which satisfies the app clock-skew rule', () => {
      expect(classified('assertion_issued_in_future', CURRENT)).toBe(true)
      expect(classified('assertion_issued_in_future')).toBe(true)
    })

    it('sends the expired 401 with a Date 10 minutes off, which satisfies the app clock-skew rule only because of that Date', () => {
      expect(faultOf('assertion_expired_clock_skew').date_skew_minutes).toBe(10)
      expect(classified('assertion_expired_clock_skew', SKEWED)).toBe(true)
      expect(classified('assertion_expired_clock_skew', CURRENT)).toBe(false)
    })

    it('sends the signature failure with a text the app clock-skew rule does not match', () => {
      expect(classified('bad_client_assertion', SKEWED)).toBe(false)
      expect(classified('bad_client_assertion')).toBe(false)
    })
  })

  describe('registration', () => {
    it('lets the app tell an unsupported OS from other client metadata errors', () => {
      expect(iasCode('unsupported_os_version')).toBe('invalid_client_metadata')
      expect(description('unsupported_os_version').toLowerCase()).toContain('unsupported os version')
      expect(iasCode('invalid_client_metadata')).toBe('invalid_client_metadata')
      expect(description('invalid_client_metadata').toLowerCase()).not.toContain('unsupported os version')
    })
  })

  describe('pairing login', () => {
    // The `AppEventCode`s of the app's verifyDeviceAssertionErrorPolicy map (clientErrorPolicies.ts).
    it.each([
      'invalid_pairing_code',
      'login_remembered_device_invalid_pairing_code',
      'login_same_device_invalid_pairing_code',
      'login_server_error',
      'login_parse_uri',
    ])('%s is a 400 with its name as the code, which the app handles', (name) => {
      expect(faultOf(name).status).toBe(400)
      expect(iasCode(name)).toBe(name)
      expect(APP_HANDLED_CODES).toContain(name)
    })

    // Mirrors the app's unsupportedOsOnAssertionErrorPolicy: a 401 whose `errorMessage` contains "unsupported os".
    it('sends the unsupported-OS 401 with an errorMessage the app matches and no error pair', () => {
      const { status, body } = faultOf('pairing_unsupported_os')
      expect(status).toBe(401)
      expect(iasCode('pairing_unsupported_os')).toBeUndefined()
      expect((body as { errorMessage: string }).errorMessage.toLowerCase()).toContain('unsupported os')
    })
  })

  describe('any route', () => {
    it.each(['too_many_attempts', 'err_299_keys_out_of_sync', 'err_300_empty_response'])(
      '%s has its name as the code',
      (name) => {
        expect(iasCode(name)).toBe(name)
      }
    )

    it('answers rate_limited with a 429, delay-seconds Retry-After and no error code', () => {
      expect(faultOf('rate_limited').status).toBe(429)
      expect(iasCode('rate_limited')).toBeUndefined()
      expect(headerOf('rate_limited', 'Retry-After')).toMatch(/^\d+$/)
    })
  })

  describe('fallback probes', () => {
    it.each(['slow_down', 'invalid_grant', 'expired_token'])('%s is not among the app error-policy codes', (name) => {
      expect(iasCode(name)).toBe(name)
      expect(APP_HANDLED_CODES).not.toContain(name)
    })

    it('sends error_without_description a string `error` and a null `error_description`', () => {
      const body = bodyOf('error_without_description')
      expect(typeof body.error).toBe('string')
      expect(body.error_description).toBeNull()
      expect(iasCode('error_without_description')).toBeUndefined()
    })
  })

  it('gives every entry but the five exceptions a non-empty error and error_description', () => {
    const exceptions = [
      'birthdate_lockout',
      'rate_limited',
      'error_without_description',
      'pairing_unsupported_os',
      'outage',
    ]
    for (const name of FAULT_CATALOGUE.keys()) {
      if (exceptions.includes(name)) continue
      const body = bodyOf(name)
      expect(typeof body.error === 'string' && body.error !== '').toBe(true)
      expect(typeof body.error_description === 'string' && body.error_description !== '').toBe(true)
    }
  })
})

describe('entriesFor', () => {
  const namesFor = (route: string) => entriesFor(route).map(([name]) => name)

  it('is sorted by name', () => {
    for (const route of ['token', 'device_authorization', 'cardtap_status', 'no_such_route']) {
      const names = namesFor(route)
      expect(names).toEqual([...names].sort())
    }
  })

  it('lists every any-route entry on every route, even one no entry is bound to', () => {
    const anyNames = [...FAULT_CATALOGUE].filter(([, entry]) => entry.routes === 'any').map(([name]) => name)
    expect(anyNames.length).toBeGreaterThan(0)
    for (const route of ['token', 'discovery', 'no_such_route']) {
      expect(namesFor(route)).toEqual(expect.arrayContaining(anyNames))
    }
    expect(namesFor('no_such_route')).toEqual([...anyNames].sort())
  })

  it('lists a bound entry only on its routes', () => {
    expect(namesFor('device_authorization')).toContain('card_expired')
    expect(namesFor('token')).not.toContain('card_expired')
    expect(namesFor('register_update')).toContain('invalid_client_metadata')
    expect(namesFor('register_read')).not.toContain('invalid_client_metadata')
    expect(namesFor('cardtap_status')).toContain('outage')
    expect(namesFor('token')).not.toContain('outage')
  })
})

describe('docs/fault-catalogue.md', () => {
  const doc = readFileSync(new URL('../../../docs/fault-catalogue.md', import.meta.url), 'utf8')
  const live = doc.split('\n## Pending')[0]
  const documented = [...live.matchAll(/^\| `([a-z0-9_]+)`\s*\|/gm)].map((match) => match[1])

  it('has one row for every catalogue name and none for a name the catalogue lacks', () => {
    expect([...documented].sort()).toEqual([...FAULT_CATALOGUE.keys()].sort())
  })
})
