import { Injectable } from '@nestjs/common'

import { ClientRegistration, ClientStore, MobileAppState, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { SetMobileAppExpiryResponse } from '../dto/test-api.dto.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import { validateMobileAppExpiry, validateMobileAppStatus } from './test-api.validation.js'

/** The paired app's account state, which the token and userinfo services read from the client record. */
@Injectable()
export class MobileAppService {
  constructor(
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  /** Activated becomes Suspended and back; the expiry is kept. */
  toggleStatus(usercode: string, body: unknown): void {
    validateMobileAppStatus(body)
    const client = this.mobileAppClient(usercode)
    const current = client.mobileApp ?? { status: MobileAppStatus.Activated }
    if (current.status === MobileAppStatus.Expired) throw new EmptyBodyException(400)

    const status = current.status === MobileAppStatus.Activated ? MobileAppStatus.Suspended : MobileAppStatus.Activated
    this.save(client, { ...current, status })
  }

  /** A date strictly before `now` also expires the app. */
  setExpiry(usercode: string, body: unknown, now: Date = new Date()): SetMobileAppExpiryResponse {
    const { expiryDate, expiresAt } = validateMobileAppExpiry(body)
    const client = this.mobileAppClient(usercode)
    if (client.mobileApp !== undefined && client.mobileApp.status !== MobileAppStatus.Activated) {
      throw new EmptyBodyException(400)
    }

    this.save(
      client,
      expiresAt.getTime() < now.getTime()
        ? {
            status: MobileAppStatus.Expired,
            expiresAt,
            expiredAt: now,
          }
        : { status: MobileAppStatus.Activated, expiresAt }
    )
    return { expiryDate }
  }

  suspendedAppsOf(identityId: string): ClientRegistration[] {
    return this.registrations
      .devicesOf(identityId)
      .filter((client) => client.mobileApp?.status === MobileAppStatus.Suspended)
  }

  activate(client: ClientRegistration): void {
    this.save(client, { ...client.mobileApp, status: MobileAppStatus.Activated })
  }

  // The client can be unregistered because device authorization does not check it.
  private mobileAppClient(usercode: string): ClientRegistration {
    const record = this.deviceCodes.getByUserCode(usercode)
    const client = this.registrations.isRegistered(record) ? this.clients.get(record.clientId) : undefined
    if (client === undefined) throw new EmptyBodyException(400)
    return client
  }

  private save(client: ClientRegistration, mobileApp: MobileAppState): void {
    this.clients.save({ ...client, mobileApp })
  }
}
