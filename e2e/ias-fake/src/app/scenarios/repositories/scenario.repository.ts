import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'

import type { CryptoFaultDto } from '../../crypto/dto/crypto-fault.dto.js'
import type {
  LifetimeDto,
  PatchFaultDto,
  ScenarioView,
  StoredFaultDto,
  TransportFaultDto,
} from '../dto/scenario.dto.js'

export type ResponseFault = {
  name?: string
  kind?: never
  status: number
  body?: unknown
  headers: Record<string, string>
  date_skew_minutes?: number
}
export type TransportFault = { name?: string; status?: never; body?: never; headers?: never } & TransportFaultDto
export type CryptoFault = { name?: string; status?: never; body?: never; headers?: never } & CryptoFaultDto
export type PatchFault = { name?: string; status?: never; body?: never; headers?: never } & PatchFaultDto
export type Fault = ResponseFault | TransportFault | CryptoFault | PatchFault

export type ScenarioTarget = { kind: 'client'; clientId: string; usercode?: string } | { kind: 'global' }

/** A scenario's owner as a lookup key: a client id, or the global bucket. */
export type TargetSelector = { kind: 'client'; clientId: string } | { kind: 'global' }

export type ScenarioInput = {
  route: string
  target: ScenarioTarget
  /** One entry per call the scenario affects; null is a pass-through. */
  steps: (Fault | null)[]
  /** A sticky scenario has one step that never advances. */
  sticky: boolean
  echo: { fault?: Fault; lifetime?: LifetimeDto; sequence?: (Fault | 'pass')[] }
}

type Scenario = ScenarioInput & { id: string; cursor: number }

/**
 * Client and global scenarios sit in separate maps, so a client id can never collide
 * with the global target.
 */
@Injectable()
export class ScenarioRepository {
  private readonly clients = new Map<string, Map<string, Scenario>>()
  private readonly global = new Map<string, Scenario>()

  upsert(input: ScenarioInput): ScenarioView {
    const scenario: Scenario = { ...input, id: randomUUID(), cursor: 0 }
    if (input.target.kind === 'global') {
      this.global.set(input.route, scenario)
    } else {
      const byRoute = this.clients.get(input.target.clientId) ?? new Map<string, Scenario>()
      byRoute.set(input.route, scenario)
      this.clients.set(input.target.clientId, byRoute)
    }
    return toView(scenario)
  }

  list(target?: TargetSelector): ScenarioView[] {
    let scenarios: Scenario[]
    if (!target) {
      scenarios = [...this.global.values(), ...[...this.clients.values()].flatMap((byRoute) => [...byRoute.values()])]
    } else if (target.kind === 'global') {
      scenarios = [...this.global.values()]
    } else {
      scenarios = [...(this.clients.get(target.clientId)?.values() ?? [])]
    }
    return scenarios.map(toView)
  }

  /**
   * Consumes the next step of the scenario that applies. A scenario for the client
   * shadows a global one, including when its next step is a pass-through.
   */
  take(route: string, clientId: string | undefined): { id: string; fault: Fault | null } | undefined {
    const byRoute = clientId === undefined ? undefined : this.clients.get(clientId)
    const clientScenario = byRoute?.get(route)
    const scenario = clientScenario ?? this.global.get(route)
    if (!scenario) return undefined

    const fault = scenario.steps[scenario.cursor]
    if (!scenario.sticky) {
      scenario.cursor += 1
      if (scenario.cursor >= scenario.steps.length) this.remove(scenario)
    }
    return { id: scenario.id, fault }
  }

  clearTarget(target: TargetSelector): void {
    if (target.kind === 'global') this.global.clear()
    else this.clients.delete(target.clientId)
  }

  clearAll(): void {
    this.clients.clear()
    this.global.clear()
  }

  private remove(scenario: Scenario) {
    if (scenario.target.kind === 'global') {
      this.global.delete(scenario.route)
      return
    }
    const byRoute = this.clients.get(scenario.target.clientId)
    byRoute?.delete(scenario.route)
    if (byRoute?.size === 0) this.clients.delete(scenario.target.clientId)
  }
}

const toView = (scenario: Scenario): ScenarioView => ({
  id: scenario.id,
  route: scenario.route,
  target:
    scenario.target.kind === 'global'
      ? { global: true }
      : {
          client_id: scenario.target.clientId,
          ...(scenario.target.usercode === undefined ? {} : { usercode: scenario.target.usercode }),
        },
  ...(scenario.echo.fault ? { fault: asSet(scenario.echo.fault) } : {}),
  ...(scenario.echo.lifetime === undefined ? {} : { lifetime: scenario.echo.lifetime }),
  ...(scenario.echo.sequence
    ? { sequence: scenario.echo.sequence.map((step) => (step === 'pass' ? step : asSet(step))) }
    : {}),
  remaining: scenario.sticky ? null : scenario.steps.length - scenario.cursor,
})

const asSet = (fault: Fault): StoredFaultDto => {
  if (fault.kind !== undefined) return fault
  const { headers, ...rest } = fault
  return Object.keys(headers).length === 0 ? rest : { ...rest, headers }
}
