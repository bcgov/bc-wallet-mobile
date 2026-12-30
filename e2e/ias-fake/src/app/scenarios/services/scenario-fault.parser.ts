import { validateHeaderName, validateHeaderValue } from 'node:http'

import {
  CRYPTO_FAULT_KINDS,
  CryptoFaultRejected,
  isCryptoFaultKind,
  parseCryptoFault,
} from '../../crypto/services/crypto-fault.parser.js'
import type { FaultDto, TransportFaultDto } from '../dto/scenario.dto.js'
import { allowsRoute, CatalogueEntry, entriesFor, FAULT_CATALOGUE, faultFor } from '../fault-catalogue.js'
import { PATCH_ROUTES } from '../patch-fault.js'
import type {
  CryptoFault,
  Fault,
  PatchFault,
  ResponseFault,
  TransportFault,
} from '../repositories/scenario.repository.js'
import { firstUnknownKey, IntegerRange, invalid, isIntegerIn, isRecord, Raw } from './parser-support.js'

export type FaultContext = { route: string; maxHoldMs: number }

const FAULT_KEYS = Object.keys({ status: true, body: true, headers: true, date_skew_minutes: true } satisfies Record<
  keyof FaultDto,
  true
>)
const TRANSPORT_KINDS = {
  date_skew: ['minutes'],
  drop: [],
  hang: [],
  latency: ['ms'],
  no_date: [],
} satisfies Record<TransportFaultDto['kind'], string[]>
const PATCH_KIND = 'patch'
const KNOWN_KINDS = [...Object.keys(TRANSPORT_KINDS), ...CRYPTO_FAULT_KINDS, PATCH_KIND]
  .sort((a, b) => (a < b ? -1 : 1))
  .join(', ')
const MAX_SKEW_MINUTES = 1440
const SKEW_RANGE: IntegerRange = { min: -MAX_SKEW_MINUTES, max: MAX_SKEW_MINUTES }
const STATUS_RANGE: IntegerRange = { min: 200, max: 599 }
const BODYLESS_STATUSES = new Set([204, 205, 304])
// The filter or Node owns these; a fault that set them could corrupt the response.
const FORBIDDEN_HEADERS = new Set([
  'date',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'trailer',
  'te',
])

const isTransportKind = (kind: string): kind is TransportFaultDto['kind'] => Object.hasOwn(TRANSPORT_KINDS, kind)

const isSkewMinutes = (value: unknown): value is number => isIntegerIn(value, SKEW_RANGE) && value !== 0

const skewMinutes = (value: unknown, field: string): number => {
  if (!isSkewMinutes(value)) {
    throw invalid(`${field} must be a non-zero integer from -${MAX_SKEW_MINUTES} to ${MAX_SKEW_MINUTES}`)
  }
  return value
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isHeaderValue = (value: unknown): value is string | number => typeof value === 'string' || isFiniteNumber(value)

const requireHttpHeader = (name: string, value: string) => {
  try {
    validateHeaderName(name)
    validateHeaderValue(name, value)
  } catch {
    throw invalid(`header ${name} is not a valid HTTP header`)
  }
}

const claimHeaderName = (name: string, seen: Set<string>) => {
  const lower = name.toLowerCase()
  if (FORBIDDEN_HEADERS.has(lower)) throw invalid(`header ${name} cannot be set by a scenario`)
  if (seen.has(lower)) throw invalid(`header ${name} is given twice`)
  seen.add(lower)
}

const headerValue = (name: string, raw: unknown, seen: Set<string>): string => {
  claimHeaderName(name, seen)
  if (!isHeaderValue(raw)) throw invalid(`header ${name} must be a string or a number`)
  const value = String(raw)
  requireHttpHeader(name, value)
  return value
}

const parseHeaders = (headers: unknown): Record<string, string> => {
  if (headers === undefined) return {}
  if (!isRecord(headers)) throw invalid('fault headers must be an object')
  const parsed: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [name, raw] of Object.entries(headers)) {
    parsed[name] = headerValue(name, raw, seen)
  }
  return parsed
}

const parseStatus = (status: unknown): number => {
  if (!isIntegerIn(status, STATUS_RANGE)) throw invalid('fault status must be an integer from 200 to 599')
  return status
}

const optionalBody = (raw: Raw<FaultDto>) => ('body' in raw ? { body: raw.body } : {})

const optionalSkew = (raw: Raw<FaultDto>) =>
  'date_skew_minutes' in raw ? { date_skew_minutes: skewMinutes(raw.date_skew_minutes, 'date_skew_minutes') } : {}

const parseResponseFault = (fault: Record<string, unknown>): ResponseFault => {
  const unknown = firstUnknownKey(fault, FAULT_KEYS)
  if (unknown !== undefined) throw invalid(`unknown fault field: ${unknown}`)
  const raw: Raw<FaultDto> = fault
  const status = parseStatus(raw.status)
  if (BODYLESS_STATUSES.has(status) && 'body' in raw) throw invalid(`a ${status} response cannot carry a body`)
  return { status, ...optionalBody(raw), headers: parseHeaders(raw.headers), ...optionalSkew(raw) }
}

const latencyMs = (ms: unknown, maxHoldMs: number): number => {
  if (!isIntegerIn(ms, { min: 1, max: maxHoldMs }))
    throw invalid(`latency ms must be an integer from 1 to ${maxHoldMs}`)
  return ms
}

const parseTransportFault = (
  kind: TransportFaultDto['kind'],
  fault: Record<string, unknown>,
  context: FaultContext
): TransportFault => {
  const unknown = firstUnknownKey(fault, ['kind', ...TRANSPORT_KINDS[kind]])
  if (unknown !== undefined) throw invalid(`unknown ${kind} fault field: ${unknown}`)
  if (kind === 'date_skew') return { kind, minutes: skewMinutes(fault.minutes, 'date_skew minutes') }
  if (kind === 'latency') return { kind, ms: latencyMs(fault.ms, context.maxHoldMs) }
  return { kind }
}

const parseCrypto = (fault: Record<string, unknown>, route: string): CryptoFault => {
  try {
    return parseCryptoFault(fault, route)
  } catch (error) {
    if (error instanceof CryptoFaultRejected) throw invalid(error.message)
    throw error
  }
}

const parsePatchFault = (fault: Record<string, unknown>, route: string): PatchFault => {
  const unknown = firstUnknownKey(fault, ['kind', 'merge'])
  if (unknown !== undefined) throw invalid(`unknown patch fault field: ${unknown}`)
  if (!PATCH_ROUTES.includes(route)) {
    throw invalid(`fault patch is not for route ${route} (routes: ${PATCH_ROUTES.join(', ')})`)
  }
  const { merge } = fault
  if (!isRecord(merge)) throw invalid('patch merge must be an object')
  return { kind: PATCH_KIND, merge }
}

const parseKindFault = (
  fault: Record<string, unknown>,
  context: FaultContext
): TransportFault | CryptoFault | PatchFault => {
  const { kind } = fault
  if (typeof kind !== 'string') throw invalid(`fault kind must be a string (known: ${KNOWN_KINDS})`)
  if (kind === PATCH_KIND) return parsePatchFault(fault, context.route)
  if (isCryptoFaultKind(kind)) return parseCrypto(fault, context.route)
  if (!isTransportKind(kind)) throw invalid(`unknown fault kind: ${kind} (known: ${KNOWN_KINDS})`)
  return parseTransportFault(kind, fault, context)
}

const knownNamesFor = (route: string): string[] => entriesFor(route).map(([name]) => name)

const routesOf = (entry: CatalogueEntry): string => (entry.routes === 'any' ? 'any' : entry.routes.join(', '))

const namedFault = (name: string, context: FaultContext): Fault => {
  const { route } = context
  const entry = FAULT_CATALOGUE.get(name)
  if (!entry) throw invalid(`unknown fault: ${name} (known for ${route}: ${knownNamesFor(route).join(', ')})`)
  if (!allowsRoute(entry, route)) throw invalid(`fault ${name} is not for route ${route} (routes: ${routesOf(entry)})`)
  return { ...parseFault(faultFor(entry, route), context), name }
}

/** Throws the 400 a bad fault earns: an object in one of the four shapes, or a catalogue name. */
export const parseFault = (fault: unknown, context: FaultContext): Fault => {
  if (typeof fault === 'string') return namedFault(fault, context)
  if (!isRecord(fault)) throw invalid('a fault must be an object or a catalogue name')
  return 'kind' in fault ? parseKindFault(fault, context) : parseResponseFault(fault)
}
