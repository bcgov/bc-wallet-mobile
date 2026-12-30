import { IasRoute } from '../../common/route-name/route-name.decorator.js'
import type { StatusResponse } from '../cardtap/dto/status-response.dto.js'
import { VERSIONS } from '../cardtap/services/cardtap.service.js'
import type { FaultDto } from './dto/scenario.dto.js'

/** `routes` are the only routes the entry may be set on; the app's policies are endpoint-conditional. */
export type CatalogueEntry = { routes: readonly IasRoute[] | 'any'; fault: FaultDto }

/** `route` is any route name, including module-local ones that are not an `IasRoute`. */
export const allowsRoute = ({ routes }: CatalogueEntry, route: string): boolean =>
  routes === 'any' || (routes as readonly string[]).includes(route)

/** The entries `route` accepts by name, sorted by name; the 400 text and `GET /__fake/catalogue` both read this. */
export const entriesFor = (route: string): [name: string, entry: CatalogueEntry][] =>
  [...FAULT_CATALOGUE].filter(([, catalogued]) => allowsRoute(catalogued, route)).sort(([a], [b]) => (a < b ? -1 : 1))

// HTML, not JSON: a JSON body on the 429 would stop the app mapping it to its retry-later alert.
const ERROR_503_PAGE =
  '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<title>503 - Service Unavailable</title>\n</head>\n<body>\nThe server is currently unavailable. Try again later.\n</body>\n</html>'
const ERROR_429_PAGE =
  '<!DOCTYPE html>\n<html>\n<head>\n<meta charset="UTF-8">\n<title>429 - Too Many Requests</title>\n</head>\n<body>\nToo many requests. Try again later.\n</body>\n</html>'

// TokenController sets these before the service runs; an injected fault bypasses it.
const TOKEN_ROUTE: string = IasRoute.Token
const TOKEN_HEADERS = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

/** A copy of the entry's fault for `route`, so no caller can mutate the catalogue; token responses get the token route's cache headers. */
export const faultFor = (entry: CatalogueEntry, route: string): FaultDto => {
  const fault = structuredClone(entry.fault)
  return route === TOKEN_ROUTE ? { ...fault, headers: { ...TOKEN_HEADERS, ...fault.headers } } : fault
}

const oauthError = (
  error: string,
  description: string | null,
  status = 400,
  headers: Record<string, string> = {}
): FaultDto => ({
  status,
  body: { error, error_description: description },
  ...(Object.keys(headers).length === 0 ? {} : { headers }),
})

const entry = (routes: CatalogueEntry['routes'], fault: FaultDto): CatalogueEntry => ({ routes, fault })

const DEVICE_AUTHORIZATION = [IasRoute.DeviceAuthorization] as const
const LOGIN_REJECTED = [IasRoute.DeviceAuthorization, IasRoute.ClientMetadata] as const
const TOKEN = [IasRoute.Token] as const
const REGISTRATION = [IasRoute.Register, IasRoute.RegisterUpdate] as const
const LOGIN_ASSERTION = [IasRoute.LoginAssertion] as const
const CARDTAP_STATUS = [IasRoute.CardtapStatus] as const

// A canned body cannot use PublicUrlService.urlFor, so contactLink is the fixed SIT page.
const OUTAGE_STATUS = {
  ...VERSIONS,
  service: 'IAS',
  status: 'unavailable',
  statusMessage: 'NOT PRODUCTION. Synthetic outage set by the BCSC IAS fake.',
  contactLink: 'https://idsit.gov.bc.ca/static/help/contact-us.html',
} satisfies StatusResponse

// The app looks for the card code in the description of an `invalid_request`.
const cardError = (code: string) => entry(DEVICE_AUTHORIZATION, oauthError('invalid_request', code))

const synthetic = (name: string, routes: CatalogueEntry['routes'], status = 400, headers?: Record<string, string>) =>
  entry(routes, oauthError(name, `Fault catalogue entry: ${name}`, status, headers))
const tokenSynthetic = (name: string) => synthetic(name, TOKEN)

// An id or a date at the end of a message is the fixed text `fault-catalogue`.
const tokenError = (error: string, description: string, status = 400) =>
  entry(TOKEN, oauthError(error, description, status))

export const FAULT_CATALOGUE: ReadonlyMap<string, CatalogueEntry> = new Map<string, CatalogueEntry>([
  ['invalid_parameter', cardError('invalid_parameter')],
  ['card_not_found', cardError('card_not_found')],
  ['card_expired', cardError('card_expired')],
  ['card_inactive', cardError('card_inactive')],
  ['card_replaced', cardError('card_replaced')],
  ['card_cancelled', cardError('card_cancelled')],
  ['card_renewed', cardError('card_renewed')],
  ['card_problem', cardError('card_problem')],
  ['additional_card', cardError('additional_card')],
  ['under_minimum_age', cardError('under_minimum_age')],
  ['over_maximum_age', cardError('over_maximum_age')],
  ['too_many_mobile_cards', cardError('too_many_mobile_cards')],
  [
    'invalid_registration_request',
    entry(
      DEVICE_AUTHORIZATION,
      oauthError('invalid_registration_request', 'Cannot complete registration, client is in invalid state')
    ),
  ],
  [
    'birthdate_lockout',
    entry(DEVICE_AUTHORIZATION, {
      status: 503,
      headers: { 'Retry-After': '600', 'Content-Type': 'text/html' },
      body: ERROR_503_PAGE,
    }),
  ],
  ['login_rejected_400', synthetic('login_rejected_400', LOGIN_REJECTED)],
  ['login_rejected_401', synthetic('login_rejected_401', LOGIN_REJECTED, 401)],
  ['login_rejected_403', synthetic('login_rejected_403', LOGIN_REJECTED, 403)],

  ['authorization_pending', tokenError('authorization_pending', 'Authorization pending for code fault-catalogue')],
  ['verify_not_complete', tokenSynthetic('verify_not_complete')],
  ['already_verified', tokenSynthetic('already_verified')],
  ['user_input_expired_verify_request', tokenSynthetic('user_input_expired_verify_request')],
  ['no_tokens_returned', tokenSynthetic('no_tokens_returned')],
  ['invalid_token', tokenError('invalid_token', 'Invalid refresh token: fault-catalogue', 401)],
  ['client_not_found', tokenError('unauthorized', 'Could not find client: fault-catalogue', 401)],
  ['refresh_token_not_owned', tokenError('invalid_client', 'Client does not own the presented refresh token', 401)],
  [
    'assertion_issued_in_future',
    tokenError('unauthorized', 'Assertion Token was issued in the future: fault-catalogue', 401),
  ],
  [
    'assertion_expired_clock_skew',
    entry(TOKEN, {
      ...oauthError('unauthorized', 'Assertion Token is expired: fault-catalogue', 401),
      date_skew_minutes: 10,
    }),
  ],
  [
    'bad_client_assertion',
    tokenError('unauthorized', 'Signature did not validate for presented JWT authentication.', 401),
  ],

  [
    'invalid_client_metadata',
    entry(REGISTRATION, oauthError('invalid_client_metadata', 'Unsupported OS/App version.')),
  ],
  [
    'unsupported_os_version',
    entry(REGISTRATION, oauthError('invalid_client_metadata', 'Unsupported OS version. [OS=iOS, Version=12.0]')),
  ],

  // JSON `{"errorMessage": ...}`, not an OAuth error, and the app replays a 401 once.
  ['pairing_unsupported_os', entry(LOGIN_ASSERTION, { status: 401, body: { errorMessage: 'unsupported OS' } })],
  ['invalid_pairing_code', synthetic('invalid_pairing_code', LOGIN_ASSERTION)],
  [
    'login_remembered_device_invalid_pairing_code',
    synthetic('login_remembered_device_invalid_pairing_code', LOGIN_ASSERTION),
  ],
  ['login_same_device_invalid_pairing_code', synthetic('login_same_device_invalid_pairing_code', LOGIN_ASSERTION)],
  ['login_server_error', synthetic('login_server_error', LOGIN_ASSERTION)],
  ['login_parse_uri', synthetic('login_parse_uri', LOGIN_ASSERTION)],

  ['too_many_attempts', synthetic('too_many_attempts', 'any')],
  ['err_299_keys_out_of_sync', synthetic('err_299_keys_out_of_sync', 'any')],
  ['err_300_empty_response', synthetic('err_300_empty_response', 'any')],
  [
    'rate_limited',
    entry('any', {
      status: 429,
      headers: { 'Retry-After': '60', 'Content-Type': 'text/html' },
      body: ERROR_429_PAGE,
    }),
  ],

  ['slow_down', tokenSynthetic('slow_down')],
  ['invalid_grant', tokenError('invalid_grant', 'Invalid device code: fault-catalogue')],
  ['expired_token', tokenError('expired_token', 'Device code has expired fault-catalogue')],
  // `error_description` is null, so the app ignores `error`.
  ['error_without_description', entry('any', oauthError('invalid_scope', null))],

  ['outage', entry(CARDTAP_STATUS, { status: 200, body: OUTAGE_STATUS })],
])
