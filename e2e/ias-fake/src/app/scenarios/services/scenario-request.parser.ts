import type { LifetimeDto, PutScenarioDto } from '../dto/scenario.dto.js'
import type { Fault, ScenarioInput, ScenarioTarget } from '../repositories/scenario.repository.js'
import { firstUnknownKey, IntegerRange, invalid, isIntegerIn, isRecord, Raw } from './parser-support.js'
import type { RouteCatalogService } from './route-catalog.service.js'
import { FaultContext, parseFault } from './scenario-fault.parser.js'

export type ScenarioRequestContext = {
  routes: Pick<RouteCatalogService, 'has' | 'names'>
  clientIdForUsercode: (usercode: string) => string
  maxHoldMs: number
}

type Plan = Pick<ScenarioInput, 'steps' | 'sticky' | 'echo'>

const PUT_KEYS = Object.keys({
  route: true,
  client_id: true,
  usercode: true,
  global: true,
  fault: true,
  lifetime: true,
  sequence: true,
} satisfies Record<keyof PutScenarioDto, true>)
const TARGET_KEYS = ['client_id', 'usercode', 'global'] as const satisfies readonly (keyof PutScenarioDto)[]
const MAX_CALLS = 1000
const MAX_SEQUENCE = 100
const CALLS_RANGE: IntegerRange = { min: 1, max: MAX_CALLS }

const requirePutBody = (body: unknown): Raw<PutScenarioDto> => {
  if (!isRecord(body)) throw invalid('the body must be a JSON object')
  const unknown = firstUnknownKey(body, PUT_KEYS)
  if (unknown !== undefined) throw invalid(`unknown field: ${unknown}`)
  return body
}

const requireNonEmptyString = (field: string, value: unknown): string => {
  if (typeof value !== 'string' || value === '') throw invalid(`${field} must be a non-empty string`)
  return value
}

const parseRoute = (put: Raw<PutScenarioDto>, routes: ScenarioRequestContext['routes']): string => {
  const route = requireNonEmptyString('route', put.route)
  if (!routes.has(route)) throw invalid(`unknown route: ${route} (known: ${routes.names().join(', ')})`)
  return route
}

const globalTarget = (value: unknown): ScenarioTarget => {
  if (value !== true) throw invalid('global accepts only true')
  return { kind: 'global' }
}

const parseTarget = (put: Raw<PutScenarioDto>, context: ScenarioRequestContext): ScenarioTarget => {
  const chosen = TARGET_KEYS.filter((key) => put[key] !== undefined)
  if (chosen.length !== 1) throw invalid('give exactly one of client_id, usercode, global')
  const [key] = chosen
  if (key === 'global') return globalTarget(put.global)
  const value = requireNonEmptyString(key, put[key])
  if (key === 'client_id') return { kind: 'client', clientId: value }
  return { kind: 'client', clientId: context.clientIdForUsercode(value), usercode: value }
}

const requireFaultOrSequence = (put: Raw<PutScenarioDto>) => {
  const hasFaultOrLifetime = put.fault !== undefined || put.lifetime !== undefined
  if (hasFaultOrLifetime === (put.sequence !== undefined)) throw invalid('give either fault with lifetime, or sequence')
}

const isStepList = (value: unknown): value is unknown[] =>
  Array.isArray(value) && isIntegerIn(value.length, { min: 1, max: MAX_SEQUENCE })

const sequencePlan = (sequence: unknown, context: FaultContext): Plan => {
  if (!isStepList(sequence)) throw invalid(`sequence must have 1 to ${MAX_SEQUENCE} steps`)
  const steps: (Fault | 'pass')[] = sequence.map((step) => (step === 'pass' ? 'pass' : parseFault(step, context)))
  return { steps: steps.map((step) => (step === 'pass' ? null : step)), sticky: false, echo: { sequence: steps } }
}

const isNamedLifetime = (lifetime: unknown): lifetime is 'sticky' | 'once' =>
  lifetime === 'sticky' || lifetime === 'once'

const callsLifetime = (lifetime: unknown): { calls: number } | undefined => {
  if (!isRecord(lifetime) || firstUnknownKey(lifetime, ['calls']) !== undefined) return undefined
  const { calls } = lifetime
  return isIntegerIn(calls, CALLS_RANGE) ? { calls } : undefined
}

const parseLifetime = (lifetime: unknown): LifetimeDto => {
  if (isNamedLifetime(lifetime)) return lifetime
  const calls = callsLifetime(lifetime)
  if (calls) return calls
  throw invalid(`lifetime must be "sticky", "once" or {"calls": 1 to ${MAX_CALLS}}`)
}

const stepCount = (lifetime: LifetimeDto): number => (typeof lifetime === 'object' ? lifetime.calls : 1)

const lifetimePlan = (fault: unknown, lifetime: unknown, context: FaultContext): Plan => {
  if (fault === undefined || lifetime === undefined) throw invalid('fault and lifetime go together')
  const parsedFault = parseFault(fault, context)
  const parsedLifetime = parseLifetime(lifetime)
  return {
    steps: Array.from({ length: stepCount(parsedLifetime) }, () => parsedFault),
    sticky: parsedLifetime === 'sticky',
    echo: { fault: parsedFault, lifetime: parsedLifetime },
  }
}

/**
 * Parses a `PUT /__fake/scenarios` body into what the repository stores, throwing the 400 it earns.
 */
export const parseScenarioRequest = (body: unknown, context: ScenarioRequestContext): ScenarioInput => {
  const put = requirePutBody(body)
  const route = parseRoute(put, context.routes)
  const target = parseTarget(put, context)
  requireFaultOrSequence(put)
  const faultContext = { route, maxHoldMs: context.maxHoldMs }
  const plan =
    put.sequence === undefined
      ? lifetimePlan(put.fault, put.lifetime, faultContext)
      : sequencePlan(put.sequence, faultContext)
  return { route, target, ...plan }
}
