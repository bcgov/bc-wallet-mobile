import { Injectable } from '@nestjs/common'
import type { Request } from 'express'
import { IncomingHttpHeaders } from 'node:http'

import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { StoreResetService } from '../../../common/store/store-reset.service.js'
import { clientIdFor } from '../../bearer-auth/client-selector.js'
import type { RequestLogEntry } from '../dto/request-log.dto.js'
import type { ScenarioView } from '../dto/scenario.dto.js'
import { RequestLogRepository } from '../repositories/request-log.repository.js'
import { Fault, ScenarioInput, ScenarioRepository, TargetSelector } from '../repositories/scenario.repository.js'
import { ClientResolverService } from './client-resolver.service.js'
import { carriesBody, hasQuery, invalid } from './parser-support.js'
import { RouteCatalogService } from './route-catalog.service.js'
import { parseScenarioRequest } from './scenario-request.parser.js'
import { parseSelector, Selector } from './scenario-selector.parser.js'
import { TransportFaultService } from './transport-fault.service.js'

@Injectable()
export class ScenariosService {
  constructor(
    private readonly scenarios: ScenarioRepository,
    private readonly log: RequestLogRepository,
    private readonly catalog: RouteCatalogService,
    private readonly resolver: ClientResolverService,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly stores: StoreResetService,
    private readonly transport: TransportFaultService
  ) {}

  set(query: unknown, body: unknown): ScenarioView {
    if (hasQuery(query)) throw invalid('PUT takes its target in the body, not the query string')
    return this.scenarios.upsert(this.parsePut(body))
  }

  list(query: unknown): { scenarios: ScenarioView[] } {
    const selector = parseSelector(query, ['client_id', 'usercode', 'global'], false)
    if (!selector) return { scenarios: this.scenarios.list() }
    return { scenarios: this.scenarios.list(this.scenarioTarget(selector)) }
  }

  clear(query: unknown): void {
    const selector = parseSelector(query, ['client_id', 'usercode', 'global'], true)
    if (selector) this.scenarios.clearTarget(this.scenarioTarget(selector))
  }

  // A request that still carries bytes must not fall through to a full reset.
  reset(query: unknown, headers: IncomingHttpHeaders): void {
    if (carriesBody(headers)) {
      throw invalid('reset takes its target in the query string, not a body')
    }
    const selector = parseSelector(query, ['client_id', 'usercode'], false)
    if (!selector) {
      this.transport.cancel()
      this.stores.resetAll()
      this.scenarios.clearAll()
      this.log.clearAll()
      return
    }
    // Resolve a usercode first: the store reset deletes the device code that maps it.
    const clientId = clientIdFor(selector, this.deviceCodes)
    this.transport.cancel(clientId)
    this.stores.reset(clientId)
    this.scenarios.clearTarget({ kind: 'client', clientId })
    this.log.clear(clientId)
  }

  /** Ends the delayed and hung calls attributed to `clientId`, as a reset of that client does. */
  endHeldCalls(clientId: string): void {
    this.transport.cancel(clientId)
  }

  requests(query: unknown): { requests: RequestLogEntry[] } {
    const selector = parseSelector(query, ['client_id', 'usercode', 'unattributed'], true)
    if (selector?.name === 'unattributed') return { requests: this.log.newestFirst(undefined) }
    return { requests: this.log.newestFirst(selector && clientIdFor(selector, this.deviceCodes)) }
  }

  apply(route: string, req: Request): { clientId?: string; scenarioId?: string; fault?: Fault } {
    const clientId = this.resolver.resolve(req)
    const taken = this.scenarios.take(route, clientId)
    return { clientId, ...(taken?.fault ? { scenarioId: taken.id, fault: taken.fault } : {}) }
  }

  openLogEntry(clientId: string | undefined, entry: Omit<RequestLogEntry, 'status'>) {
    return this.log.open(clientId, entry)
  }

  private scenarioTarget(selector: Selector): TargetSelector {
    return selector.name === 'global'
      ? { kind: 'global' }
      : { kind: 'client', clientId: clientIdFor(selector, this.deviceCodes) }
  }

  private parsePut(body: unknown): ScenarioInput {
    return parseScenarioRequest(body, {
      routes: this.catalog,
      clientIdForUsercode: (value) => clientIdFor({ name: 'usercode', value }, this.deviceCodes),
      maxHoldMs: this.transport.maxHoldMs,
    })
  }
}
