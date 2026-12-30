import { Injectable } from '@nestjs/common'

import { ClientRegistration, ClientStore } from '../../../common/store/client.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { CatalogueView, ClientsView, ClientView } from '../dto/control-panel.dto.js'
import { entriesFor } from '../fault-catalogue.js'
import { RequestLogRepository } from '../repositories/request-log.repository.js'
import { RouteCatalogService } from './route-catalog.service.js'

@Injectable()
export class ControlPanelService {
  constructor(
    private readonly clientStore: ClientStore,
    private readonly registrations: DeviceRegistrationsService,
    private readonly log: RequestLogRepository,
    private readonly catalog: RouteCatalogService
  ) {}

  /** Newest call first, then clients with no logged call in registration order. */
  clients(): ClientsView {
    const rows = this.clientStore.list().map((client) => this.view(client))
    const called = rows.filter((row) => row.last_call !== null).sort(byNewestCall)
    return { clients: [...called, ...rows.filter((row) => row.last_call === null)] }
  }

  catalogue(): CatalogueView {
    return {
      routes: this.catalog.names().map((route) => ({
        route,
        faults: entriesFor(route).map(([name, entry]) => ({ name, status: entry.fault.status })),
      })),
    }
  }

  // Field by field, so the access token, the keys, the device info and the identity cannot leak.
  private view(client: ClientRegistration): ClientView {
    const name = client.metadata.client_name
    return {
      client_id: client.clientId,
      client_name: typeof name === 'string' ? name : null,
      enrolled: this.registrations.identityIdOf(client.clientId) !== undefined,
      last_call: this.log.lastCallTime(client.clientId) ?? null,
    }
  }
}

// ISO 8601 UTC strings of one width order as text.
const byNewestCall = (a: ClientView, b: ClientView): number => (b.last_call ?? '').localeCompare(a.last_call ?? '')
