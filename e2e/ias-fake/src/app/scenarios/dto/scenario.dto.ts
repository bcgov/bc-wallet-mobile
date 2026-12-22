import type { CryptoFaultDto } from '../../crypto/dto/crypto-fault.dto.js'

export type FaultDto = {
  status: number
  body?: unknown
  headers?: Record<string, string | number>
  /** Shifts the response's `Date` header by this many minutes; `Date` cannot be set as a header. */
  date_skew_minutes?: number
}
export type LifetimeDto = 'sticky' | 'once' | { calls: number }
/** A fault that disturbs the transport rather than replacing the response. */
export type TransportFaultDto =
  | { kind: 'latency'; ms: number }
  | { kind: 'hang' }
  | { kind: 'drop' }
  | { kind: 'no_date' }
  | { kind: 'date_skew'; minutes: number }
/** A fault that runs the real handler, then deep-merges `merge` into its JSON object body. */
export type PatchFaultDto = { kind: 'patch'; merge: Record<string, unknown> }
/** A raw fault, a transport, crypto or patch fault, or a name from the fault catalogue. The shapes exclude each other's fields. */
export type FaultRefDto =
  | (FaultDto & { kind?: never })
  | ((TransportFaultDto | CryptoFaultDto | PatchFaultDto) & { status?: never; body?: never; headers?: never })
  | string
/** A sequence step: a fault reference, or `pass` to let the call through. */
export type StepDto = FaultRefDto

export type PutScenarioDto = {
  route: string
  client_id?: string
  usercode?: string
  global?: true
  /** Only together with `lifetime`. */
  fault?: FaultRefDto
  lifetime?: LifetimeDto
  /** Instead of `fault` and `lifetime`, e.g. [f503, f503] or [f503, 'pass', f429]. */
  sequence?: StepDto[]
}

/** A fault as echoed: header values are strings, `headers` is absent when none were set, and `name` is the catalogue name it came from. */
export type StoredFaultDto =
  | {
      name?: string
      kind?: never
      status: number
      body?: unknown
      headers?: Record<string, string>
      date_skew_minutes?: number
    }
  | ({ name?: string; status?: never; body?: never; headers?: never } & (
      | TransportFaultDto
      | CryptoFaultDto
      | PatchFaultDto
    ))
export type StoredStepDto = StoredFaultDto | 'pass'

export type ScenarioView = {
  id: string
  route: string
  target: { client_id: string; usercode?: string } | { global: true }
  fault?: StoredFaultDto
  lifetime?: LifetimeDto
  sequence?: StoredStepDto[]
  /** Steps left; null when sticky. */
  remaining: number | null
}
