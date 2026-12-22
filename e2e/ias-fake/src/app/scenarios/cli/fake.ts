// The control API's command line: `yarn fake <command>`. Node runs this source by stripping types, so it stays
// self-contained: `node:` imports and `import type` only, and erasable TypeScript only (no enums, no parameter properties).
import { realpathSync } from 'node:fs'
import { parseArgs } from 'node:util'

import type { AppVersionsView } from '../../cardtap/dto/app-versions.dto.js'
import type { ServiceNoticeView } from '../../cardtap/dto/service-notice.dto.js'
import type { CatalogueView, ClientsView } from '../dto/control-panel.dto.js'
import type { RequestLogEntry } from '../dto/request-log.dto.js'
import type { ScenarioView } from '../dto/scenario.dto.js'

export type CliIo = { stdout: (text: string) => void; stderr: (text: string) => void }

const DEFAULT_URL = 'http://localhost:3000'
const TIMEOUT_MS = 10_000
const EXIT_REFUSED = 1
const EXIT_USAGE = 2
const PLATFORMS = ['ios', 'android'] as const

/** The command line is wrong: the exit code is 2 and the usage follows. */
class UsageError extends Error {}
/** The fake refused the request or could not be reached: the exit code is 1. */
class FakeError extends Error {}

const OPTIONS = {
  url: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
  client: { type: 'string' },
  usercode: { type: 'string' },
  global: { type: 'boolean' },
  all: { type: 'boolean' },
  unattributed: { type: 'boolean' },
  route: { type: 'string' },
  fault: { type: 'string' },
  status: { type: 'string' },
  drop: { type: 'boolean' },
  once: { type: 'boolean' },
  calls: { type: 'string' },
  sticky: { type: 'boolean' },
  os: { type: 'string' },
  'min-build': { type: 'string' },
  supported: { type: 'string' },
  message: { type: 'string' },
  'contact-link': { type: 'string' },
} as const

type Flags = { [Name in keyof typeof OPTIONS]?: (typeof OPTIONS)[Name]['type'] extends 'string' ? string : boolean }
type Query = [name: string, value: string][]
type Reply = { status: number; body: unknown }
type Call = (method: string, path: string, options?: { query?: Query; body?: unknown }) => Promise<Reply>
type Result = { json: unknown; text: string }
type Context = { flags: Flags; args: string[]; call: Call }
type Command = {
  name: string
  summary: string
  usage: string
  example: string
  /** The options besides --url, --json and --help that the command reads. */
  flags: (keyof Flags)[]
  maxArgs: number
  /** Why a flag that looks right is refused, where the plain "not for this command" would mislead. */
  refuse?: Partial<Record<keyof Flags, string>>
  run: (context: Context) => Promise<Result>
}

// Control characters in a string from the fake (a client name is caller-supplied) must not reach the terminal.
const clean = (value: unknown): string => String(value).replaceAll(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '?')

const table = (header: string[], rows: string[][]): string => {
  const cells = [header, ...rows].map((row) => row.map(clean))
  const widths = header.map((_, column) => Math.max(...cells.map((row) => row[column].length)))
  return cells
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column]))
        .join('  ')
        .trimEnd()
    )
    .join('\n')
}

const lines = (values: Record<string, unknown>): string =>
  Object.entries(values)
    .map(([key, value]) => `${clean(key)}: ${clean(typeof value === 'string' ? value : JSON.stringify(value))}`)
    .join('\n')

const integer = (flag: string, value: string): number => {
  if (!/^\d+$/.test(value)) throw new UsageError(`${flag} must be a whole number`)
  return Number(value)
}

// A command reports success only for the answer it expects; anything else is wrapped as an unexpected answer.
const expectNoContent = ({ status }: Reply): void => {
  if (status !== 204) throw new Error(`expected 204, got ${status}`)
}

const expectField = ({ status, body }: Reply, field: string): Record<string, unknown> => {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  if (fields[field] === undefined) throw new Error(`expected a ${field} in the ${status} answer`)
  return fields
}

const TARGET_FLAGS = ['client', 'usercode', 'global', 'all', 'unattributed'] as const
type TargetFlag = (typeof TARGET_FLAGS)[number]

const queryFor = (flag: TargetFlag, flags: Flags): Query => {
  if (flag === 'client') return [['client_id', flags.client ?? '']]
  if (flag === 'usercode') return [['usercode', flags.usercode ?? '']]
  return flag === 'all' ? [] : [[flag, 'true']]
}

const checkChoice = (given: TargetFlag[], allowed: TargetFlag[], required: boolean): void => {
  const choices = allowed.map((flag) => `--${flag}`).join(', ')
  if (given.length > 1) throw new UsageError(`give only one of ${choices}`)
  if (given.length === 0 && required) throw new UsageError(`give one of ${choices}`)
}

/** The one target flag the command allows, as the query pair the API reads; `all` has none. */
const target = (flags: Flags, allowed: TargetFlag[], required: boolean): Query => {
  const given = TARGET_FLAGS.filter((flag) => flags[flag] !== undefined && flags[flag] !== false)
  checkChoice(given, allowed, required)
  return given.length === 0 ? [] : queryFor(given[0], flags)
}

const targetBody = (query: Query): Record<string, unknown> =>
  Object.fromEntries(query.map(([name, value]) => [name, name === 'global' ? true : value]))

const describeTarget = (view: ScenarioView['target']): string =>
  'global' in view ? 'global' : `client ${view.client_id}`

const describeFault = ({ fault, sequence }: ScenarioView): string => {
  if (sequence) return `sequence of ${sequence.length}`
  if (!fault) return ''
  return fault.name ?? fault.kind ?? String(fault.status)
}

const scenarioTable = (views: ScenarioView[]): string =>
  views.length === 0
    ? 'No scenarios.'
    : table(
        ['id', 'route', 'target', 'fault', 'remaining'],
        views.map((view) => [
          view.id,
          view.route,
          describeTarget(view.target),
          describeFault(view),
          view.remaining === null ? 'sticky' : String(view.remaining),
        ])
      )

const lifetimeFlag = (flags: Flags): unknown => {
  const given = [flags.once && 'once', flags.sticky && 'sticky', flags.calls !== undefined && 'calls'].filter(Boolean)
  if (given.length !== 1) throw new UsageError('give one of --once, --calls <n>, --sticky')
  if (flags.calls !== undefined) return { calls: integer('--calls', flags.calls) }
  return flags.once ? 'once' : 'sticky'
}

const faultFlag = (flags: Flags): unknown => {
  const given = [flags.fault !== undefined && 'fault', flags.status !== undefined && 'status', flags.drop && 'drop']
  if (given.filter(Boolean).length !== 1) throw new UsageError('give one of --fault <name>, --status <n>, --drop')
  if (flags.status !== undefined) return { status: integer('--status', flags.status) }
  return flags.drop ? { kind: 'drop' } : flags.fault
}

const clients = async ({ call }: Context): Promise<Result> => {
  const body = (await call('GET', 'clients')).body as ClientsView
  const rows = body.clients.map((client) => [
    client.client_id,
    client.client_name ?? '',
    client.enrolled ? 'yes' : 'no',
    client.last_call ?? '',
  ])
  const text = rows.length === 0 ? 'No clients.' : table(['client_id', 'name', 'enrolled', 'last call'], rows)
  return { json: body, text }
}

const catalogue = async ({ call, args }: Context): Promise<Result> => {
  const body = (await call('GET', 'catalogue')).body as CatalogueView
  const [route] = args
  const shown = route === undefined ? body.routes : body.routes.filter((entry) => entry.route === route)
  if (route !== undefined && shown.length === 0) throw new FakeError(`unknown route: ${route}`)
  const text = shown
    .flatMap(({ route: name, faults }) => [
      clean(name),
      ...faults.map((fault) => `  ${clean(fault.name)} (${fault.status})`),
    ])
    .join('\n')
  return { json: route === undefined ? body : shown[0], text }
}

const scenarioSet = async ({ call, flags }: Context): Promise<Result> => {
  const { route } = flags
  if (route === undefined) throw new UsageError('--route is required')
  const request = {
    route,
    ...targetBody(target(flags, ['client', 'usercode', 'global'], true)),
    fault: faultFlag(flags),
    lifetime: lifetimeFlag(flags),
  }
  const view = expectField(await call('PUT', 'scenarios', { body: request }), 'id') as ScenarioView
  return { json: view, text: scenarioTable([view]) }
}

const scenarioList = async ({ call, flags }: Context): Promise<Result> => {
  const query = target(flags, ['client', 'usercode', 'global'], false)
  const body = (await call('GET', 'scenarios', { query })).body as { scenarios: ScenarioView[] }
  return { json: body, text: scenarioTable(body.scenarios) }
}

const scenarioClear = async ({ call, flags }: Context): Promise<Result> => {
  expectNoContent(await call('DELETE', 'scenarios', { query: target(flags, ['client', 'usercode', 'global'], true) }))
  return { json: undefined, text: 'Cleared every scenario on that target.' }
}

const reset = async ({ call, flags }: Context): Promise<Result> => {
  const query = target(flags, ['client', 'usercode', 'all'], true)
  expectNoContent(await call('POST', 'reset', { query }))
  return { json: undefined, text: query.length === 0 ? 'Reset the whole fake.' : 'Reset that client.' }
}

const requests = async ({ call, flags }: Context): Promise<Result> => {
  const reply = await call('GET', 'requests', { query: target(flags, ['client', 'usercode', 'unattributed'], true) })
  const body = reply.body as { requests: RequestLogEntry[] }
  const rows = body.requests.map((entry) => [
    entry.time,
    entry.method,
    entry.route,
    entry.path,
    entry.status === null ? '-' : String(entry.status),
    entry.scenario ?? '',
  ])
  const text = rows.length === 0 ? 'No calls.' : table(['time', 'method', 'route', 'path', 'status', 'scenario'], rows)
  return { json: body, text }
}

const issue =
  ({ path, field }: { path: string; field: string }) =>
  async ({ call, flags }: Context) => {
    const body = expectField(await call('POST', path, { query: target(flags, ['client', 'usercode'], true) }), field)
    return { json: body, text: lines(body) }
  }

const tokenLifetime = async ({ call, flags, args }: Context): Promise<Result> => {
  if (args.length !== 1) throw new UsageError('token-lifetime takes one number of seconds')
  const query = target(flags, ['client', 'usercode'], true)
  const reply = await call('PUT', 'token-lifetime', {
    query,
    body: { refresh_token_seconds: integer('seconds', args[0]) },
  })
  const body = expectField(reply, 'refresh_token_seconds')
  return { json: body, text: lines(body) }
}

const osQuery = (os: string | undefined): Query => (os === undefined ? [] : [['os', os]])

const appVersionResult = (reply: Reply): Result => {
  expectField(reply, 'ios')
  const body = expectField(reply, 'android') as AppVersionsView
  const rows = Object.entries(body).map(([os, versions]) => [
    os,
    String(versions.min_build),
    versions.supported_versions.join(', '),
  ])
  return { json: body, text: table(['os', 'min build', 'supported versions'], rows) }
}

const appVersionShow = async ({ call }: Context): Promise<Result> => appVersionResult(await call('GET', 'app-versions'))

const appVersionSet = async ({ call, flags }: Context): Promise<Result> => {
  const { os, supported } = flags
  const minBuild = flags['min-build']
  if (minBuild === undefined && supported === undefined) throw new UsageError('give --min-build, --supported or both')
  const body = {
    ...(os === undefined ? {} : { os }),
    ...(minBuild === undefined ? {} : { min_build: integer('--min-build', minBuild) }),
    ...(supported === undefined ? {} : { supported_versions: supported.split(',').map((version) => version.trim()) }),
  }
  return appVersionResult(await call('PUT', 'app-versions', { body }))
}

const appVersionClear = async ({ call, flags }: Context): Promise<Result> => {
  const { os } = flags
  expectNoContent(await call('DELETE', 'app-versions', { query: osQuery(os) }))
  return { json: undefined, text: `Restored the default versions on ${os ?? 'both platforms'}.` }
}

const serviceNoticeResult = (reply: Reply, platforms: readonly (keyof ServiceNoticeView)[] = PLATFORMS): Result => {
  expectField(reply, 'ios')
  const body = expectField(reply, 'android') as ServiceNoticeView
  const rows = platforms.map((os) => [os, body[os]?.message ?? '-', body[os]?.contact_link ?? '-'])
  const json = Object.fromEntries(platforms.map((os) => [os, body[os]]))
  return { json, text: table(['os', 'message', 'contact link'], rows) }
}

// The GET takes no query, so --os is checked and applied here.
const serviceNoticeShow = async ({ call, flags }: Context): Promise<Result> => {
  const { os } = flags
  const shown = os === undefined ? PLATFORMS : PLATFORMS.filter((platform) => platform === os)
  if (shown.length === 0) throw new UsageError(`--os must be one of ${PLATFORMS.join(', ')}`)
  return serviceNoticeResult(await call('GET', 'service-notice'), shown)
}

const serviceNoticeSet = async ({ call, flags }: Context): Promise<Result> => {
  const { os, message } = flags
  const contactLink = flags['contact-link']
  if (message === undefined) throw new UsageError('--message is required')
  const body = {
    ...(os === undefined ? {} : { os }),
    message,
    ...(contactLink === undefined ? {} : { contact_link: contactLink }),
  }
  return serviceNoticeResult(await call('PUT', 'service-notice', { body }))
}

const serviceNoticeClear = async ({ call, flags }: Context): Promise<Result> => {
  const { os } = flags
  expectNoContent(await call('DELETE', 'service-notice', { query: osQuery(os) }))
  return { json: undefined, text: `Cleared the service notice on ${os ?? 'both platforms'}.` }
}

const deviceLimitResult = (reply: Reply): Result => {
  const body = expectField(reply, 'max_devices')
  return { json: body, text: lines(body) }
}

const deviceLimitShow = async ({ call }: Context): Promise<Result> =>
  deviceLimitResult(await call('GET', 'device-limit'))

const deviceLimitSet = async ({ call, args }: Context): Promise<Result> => {
  if (args.length !== 1) throw new UsageError('device-limit set takes one whole number')
  return deviceLimitResult(await call('PUT', 'device-limit', { body: { max_devices: integer('limit', args[0]) } }))
}

const deviceLimitClear = async ({ call }: Context): Promise<Result> => {
  expectNoContent(await call('DELETE', 'device-limit'))
  return { json: undefined, text: 'Restored the default device limit.' }
}

const COMMANDS: Command[] = [
  {
    name: 'clients',
    summary: 'List the clients the fake holds.',
    usage: 'clients',
    example: 'yarn fake clients',
    flags: [],
    maxArgs: 0,
    run: clients,
  },
  {
    name: 'catalogue',
    summary: 'List the routes and the named faults each accepts.',
    usage: 'catalogue [route]',
    example: 'yarn fake catalogue device_authorization',
    flags: [],
    maxArgs: 1,
    run: catalogue,
  },
  {
    name: 'scenario set',
    summary: "Set what a route answers on the target's next calls.",
    usage:
      'scenario set --route <name> (--client <id> | --usercode <code> | --global) (--fault <name> | --status <n> | --drop) (--once | --calls <n> | --sticky)',
    example: 'yarn fake scenario set --client 1a2b --route device_authorization --fault card_expired --once',
    flags: ['client', 'usercode', 'global', 'route', 'fault', 'status', 'drop', 'once', 'calls', 'sticky'],
    maxArgs: 0,
    run: scenarioSet,
  },
  {
    name: 'scenario list',
    summary: 'List the active scenarios, of one target or of all.',
    usage: 'scenario list [--client <id> | --usercode <code> | --global]',
    example: 'yarn fake scenario list --client 1a2b',
    flags: ['client', 'usercode', 'global'],
    maxArgs: 0,
    run: scenarioList,
  },
  {
    name: 'scenario clear',
    summary: "Back to normal: clears every scenario on the target, not one route's. A global scenario still fires.",
    usage: 'scenario clear (--client <id> | --usercode <code> | --global)',
    example: 'yarn fake scenario clear --client 1a2b',
    flags: ['client', 'usercode', 'global'],
    maxArgs: 0,
    refuse: { route: 'scenario clear works on the whole target, not one route' },
    run: scenarioClear,
  },
  {
    name: 'reset',
    summary: "Forget one client's state, or with --all everything the fake holds.",
    usage: 'reset (--client <id> | --usercode <code> | --all)',
    example: 'yarn fake reset --client 1a2b',
    flags: ['client', 'usercode', 'all'],
    maxArgs: 0,
    run: reset,
  },
  {
    name: 'requests',
    summary: "Show a client's recent calls, newest first.",
    usage: 'requests (--client <id> | --usercode <code> | --unattributed)',
    example: 'yarn fake requests --client 1a2b',
    flags: ['client', 'usercode', 'unattributed'],
    maxArgs: 0,
    run: requests,
  },
  {
    name: 'pairing-code',
    summary: 'Issue a pairing code for a client.',
    usage: 'pairing-code (--client <id> | --usercode <code>)',
    example: 'yarn fake pairing-code --client 1a2b',
    flags: ['client', 'usercode'],
    maxArgs: 0,
    run: issue({ path: 'pairing-codes', field: 'pairing_code' }),
  },
  {
    name: 'attestation',
    summary: 'Mint a transfer attestation from an enrolled client.',
    usage: 'attestation (--client <id> | --usercode <code>)',
    example: 'yarn fake attestation --usercode ABCDEFGH',
    flags: ['client', 'usercode'],
    maxArgs: 0,
    run: issue({ path: 'attestations', field: 'attestation' }),
  },
  {
    name: 'token-lifetime',
    summary: "Set the refresh-token lifetime of a client's next device-code exchange.",
    usage: 'token-lifetime <seconds> (--client <id> | --usercode <code>)',
    example: 'yarn fake token-lifetime 60 --client 1a2b',
    flags: ['client', 'usercode'],
    maxArgs: 1,
    run: tokenLifetime,
  },
  {
    name: 'app-version show',
    summary: 'Show the minimum build and supported versions the status call reports for each platform.',
    usage: 'app-version show',
    example: 'yarn fake app-version show',
    flags: [],
    maxArgs: 0,
    run: appVersionShow,
  },
  {
    name: 'app-version set',
    summary:
      "Ask the app to update: a minimum build above the app's forces it, a supported version newer than the app's offers it.",
    usage: 'app-version set [--os ios|android] [--min-build <n>] [--supported <version,...>]',
    example: 'yarn fake app-version set --os ios --min-build 99999',
    flags: ['os', 'min-build', 'supported'],
    maxArgs: 0,
    run: appVersionSet,
  },
  {
    name: 'app-version clear',
    summary: 'Restore the default versions, which ask for no update, on both platforms or the one --os names.',
    usage: 'app-version clear [--os ios|android]',
    example: 'yarn fake app-version clear',
    flags: ['os'],
    maxArgs: 0,
    run: appVersionClear,
  },
  {
    name: 'service-notice show',
    summary: 'Show the service notice published on each platform, or the one --os names.',
    usage: 'service-notice show [--os ios|android]',
    example: 'yarn fake service-notice show',
    flags: ['os'],
    maxArgs: 0,
    run: serviceNoticeShow,
  },
  {
    name: 'service-notice set',
    summary: 'Publish a notice on the status call: the app shows it as a warning banner. Replaces the whole notice.',
    usage: 'service-notice set --message <text> [--contact-link <url>] [--os ios|android]',
    example: 'yarn fake service-notice set --message "Sign-in is slow this morning."',
    flags: ['os', 'message', 'contact-link'],
    maxArgs: 0,
    run: serviceNoticeSet,
  },
  {
    name: 'service-notice clear',
    summary: 'Remove the service notice, on both platforms or the one --os names.',
    usage: 'service-notice clear [--os ios|android]',
    example: 'yarn fake service-notice clear',
    flags: ['os'],
    maxArgs: 0,
    run: serviceNoticeClear,
  },
  {
    name: 'device-limit show',
    summary: 'Show the device limit every id_token reports.',
    usage: 'device-limit show',
    example: 'yarn fake device-limit show',
    flags: [],
    maxArgs: 0,
    run: deviceLimitShow,
  },
  {
    name: 'device-limit set',
    summary: "Set the device limit: the app shows a banner when a person's device count reaches it.",
    usage: 'device-limit set <n>',
    example: 'yarn fake device-limit set 1',
    flags: [],
    maxArgs: 1,
    run: deviceLimitSet,
  },
  {
    name: 'device-limit clear',
    summary: 'Restore the default device limit.',
    usage: 'device-limit clear',
    example: 'yarn fake device-limit clear',
    flags: [],
    maxArgs: 0,
    run: deviceLimitClear,
  },
]

const helpText = (): string =>
  [
    'Usage: yarn fake <command> [options]',
    '',
    'Commands:',
    ...COMMANDS.flatMap((command) => [
      `  ${command.usage}`,
      `      ${command.summary}`,
      `      example: ${command.example}`,
    ]),
    '',
    'Options for every command:',
    `  --url <url>  The fake's address (default ${DEFAULT_URL}).`,
    '  --json       Print the response body as JSON.',
    '  --help       Print this text.',
    '',
    'Exit codes: 0 done, 1 the fake refused the request or could not be reached, 2 bad usage.',
  ].join('\n')

const isHttp = (url: URL): boolean => url.protocol === 'http:' || url.protocol === 'https:'
const hasCredentials = (url: URL): boolean => url.username !== '' || url.password !== ''
// The control paths are absolute, so a path, query or fragment on --url would be dropped without a word.
const isBareOrigin = (url: URL): boolean => url.pathname === '/' && url.search === '' && url.hash === ''

const BAD_URL =
  "--url must be the fake's http or https origin, such as http://localhost:3000, with no credentials or path"

const baseUrl = (raw: string): URL => {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new UsageError(BAD_URL)
  }
  if (!isHttp(url) || hasCredentials(url) || !isBareOrigin(url)) throw new UsageError(BAD_URL)
  return url
}

const messageOf = (body: unknown, status: number): string => {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const found = [fields.error_description, fields.error].find((value) => typeof value === 'string' && value !== '')
  return typeof found === 'string' ? found : `HTTP ${status}`
}

const parseBody = (text: string): { ok: true; body: unknown } | { ok: false } => {
  try {
    return { ok: true, body: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

type Answer = { status: number; ok: boolean; text: string }

// The timeout also covers the body, so a read that fails or stalls after the headers is the same failure as no answer.
const send = async (url: URL, method: string, body: unknown): Promise<Answer> => {
  try {
    const res = await fetch(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    return { status: res.status, ok: res.ok, text: await res.text() }
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    const cause = error instanceof Error ? error.cause : undefined
    const code = cause instanceof Error ? ((cause as NodeJS.ErrnoException).code ?? cause.message) : undefined
    if (timedOut) throw new FakeError(`${url.origin} did not answer within ${TIMEOUT_MS / 1000}s`)
    const detail = code ? ` (${code})` : ''
    throw new FakeError(`cannot reach ${url.origin}${detail}`)
  }
}

const caller =
  (base: URL): Call =>
  async (method, path, { query = [], body } = {}) => {
    const url = new URL(`/__fake/${path}`, base)
    for (const [name, value] of query) url.searchParams.set(name, value)
    const res = await send(url, method, body)
    if (res.status === 204) return { status: 204, body: undefined }
    const parsed = parseBody(res.text)
    if (!res.ok) throw new FakeError(messageOf(parsed.ok ? parsed.body : undefined, res.status))
    if (!parsed.ok) throw new FakeError(`the fake answered ${res.status} with a body that is not JSON`)
    return { status: res.status, body: parsed.body }
  }

const findCommand = (positionals: string[]): { command: Command; args: string[] } => {
  const command = COMMANDS.find((candidate) => {
    const words = candidate.name.split(' ')
    return words.every((word, index) => positionals[index] === word)
  })
  if (!command) {
    const given = positionals.slice(0, 2).join(' ')
    throw new UsageError(given === '' ? 'give a command' : `unknown command: ${given}`)
  }
  return { command, args: positionals.slice(command.name.split(' ').length) }
}

// parseArgs keeps the last of a repeated option, which would aim a command at a different target than the first.
const checkRepeats = (tokens: { kind: string; name?: string }[]): void => {
  const seen = new Set<string>()
  for (const token of tokens) {
    if (token.kind !== 'option' || token.name === undefined) continue
    if (seen.has(token.name)) throw new UsageError(`--${token.name} is given twice`)
    seen.add(token.name)
  }
}

const GLOBAL_FLAGS: Set<keyof Flags> = new Set(['url', 'json', 'help'])

const checkUsage = (command: Command, flags: Flags, args: string[]): void => {
  const stray = (Object.keys(flags) as (keyof Flags)[]).find(
    (name) => !GLOBAL_FLAGS.has(name) && !command.flags.includes(name)
  )
  if (stray) throw new UsageError(command.refuse?.[stray] ?? `--${stray} is not for this command`)
  if (args.length > command.maxArgs) throw new UsageError(`unexpected argument: ${args[command.maxArgs]}`)
}

// An answer of the wrong shape (another server on the port, say) fails inside the command, after the request succeeded.
const runCommand = async (command: Command, context: Context, base: URL): Promise<Result> => {
  try {
    return await command.run(context)
  } catch (error) {
    if (error instanceof FakeError || error instanceof UsageError) throw error
    throw new FakeError(
      `unexpected answer from ${base.origin}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

const execute = async (argv: string[], io: CliIo): Promise<void> => {
  const {
    values: flags,
    positionals,
    tokens,
  } = parseArgs({
    args: argv,
    options: OPTIONS,
    allowPositionals: true,
    tokens: true,
  })
  if (flags.help) return io.stdout(`${helpText()}\n`)
  checkRepeats(tokens)
  const { command, args } = findCommand(positionals)
  checkUsage(command, flags, args)
  const base = baseUrl(flags.url ?? DEFAULT_URL)
  const { json, text } = await runCommand(command, { flags, args, call: caller(base) }, base)
  if (!flags.json) return io.stdout(`${text}\n`)
  if (json !== undefined) io.stdout(`${JSON.stringify(json, null, 2)}\n`)
}

// parseArgs reports an unknown option or a missing value as a TypeError with an ERR_PARSE_ARGS code.
const usageMessage = (error: unknown): string | undefined => {
  if (error instanceof UsageError) return error.message
  const parseFailure =
    error instanceof TypeError && String((error as NodeJS.ErrnoException).code).startsWith('ERR_PARSE_ARGS')
  return parseFailure ? error.message : undefined
}

/** Resolves to the exit code: 0 done, 1 the fake refused or could not be reached, 2 bad usage. */
export const run = async (argv: string[], io: CliIo): Promise<number> => {
  try {
    await execute(argv, io)
    return 0
  } catch (error) {
    if (error instanceof FakeError) {
      io.stderr(`${clean(error.message)}\n`)
      return EXIT_REFUSED
    }
    const usage = usageMessage(error)
    if (usage === undefined) {
      io.stderr(`${clean(error instanceof Error ? error.message : error)}\n`)
      return EXIT_REFUSED
    }
    io.stderr(`${usage}\nRun yarn fake --help for the commands.\n`)
    return EXIT_USAGE
  }
}

// Node loads the entry module by its real path, so a path through a symlink must be resolved the same way.
const isMain = ((): boolean => {
  try {
    return realpathSync(process.argv[1]) === import.meta.filename
  } catch {
    return false
  }
})()

if (isMain) {
  process.exitCode = await run(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  })
}
