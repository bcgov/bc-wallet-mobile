import { Injectable } from '@nestjs/common'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import type { Identity } from '../../../common/store/identity.store.js'
import {
  type DecidableCode,
  effectiveStatus,
  isActivated,
  isDecidable,
  isRegistered,
  isRegistrable,
  type RegisteredCode,
  registeredIdentityId,
} from './registration-rules.js'

/**
 * Which identity a device belongs to and whether its app is active, read from the client and device-code stores,
 * and the transitions of a registration's status.
 */
@Injectable()
export class DeviceRegistrationsService {
  constructor(
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore
  ) {}

  /** A raw id: it is not checked against the identity store. */
  identityIdOf(clientId: string): string | undefined {
    return registeredIdentityId(this.deviceCodes.listByClient(clientId))
  }

  /** Every registered client of the identity, whatever its app status, in client-store order. */
  devicesOf(identityId: string): ClientRegistration[] {
    return this.clients.list().filter((client) => this.identityIdOf(client.clientId) === identityId)
  }

  effectiveStatus(client: ClientRegistration, now: Date): MobileAppStatus {
    return effectiveStatus(client, now)
  }

  /** False for a client that is not registered. */
  isActivated(clientId: string, now: Date): boolean {
    return isActivated(this.clients.get(clientId), now)
  }

  /** Raw: a blank registration address is returned as is, with no fallback to the identity's. */
  confirmedEmail(clientId: string, identity: Identity): string | undefined {
    return this.deviceCodes.verifiedEmailFor(clientId, identity.id) ?? identity.verifiedEmail
  }

  registrableCode(clientId: string, deviceCode: string, now: Date): DeviceCodeRecord | undefined {
    const record = this.deviceCodes.get(deviceCode)
    return isRegistrable(record, clientId, now) ? record : undefined
  }

  isRegistered(record: DeviceCodeRecord | undefined): record is RegisteredCode {
    return isRegistered(record)
  }

  /** Undefined for an unknown usercode and for a Completed registration. */
  decidableCode(userCode: string): DecidableCode | undefined {
    const record = this.deviceCodes.getByUserCode(userCode)
    return isDecidable(record) ? record : undefined
  }

  /** Saves `record` as Approved without its decline message; a caller's other changes land in the same write. */
  approve(record: DeviceCodeRecord): void {
    const { userMessage: _declined, ...rest } = record
    this.deviceCodes.save({ ...rest, status: DeviceCodeStatus.Approved })
  }

  decline(record: DeviceCodeRecord, userMessage: string | undefined): void {
    this.deviceCodes.save({ ...record, status: DeviceCodeStatus.Denied, userMessage })
  }

  approveTransfer(pending: DeviceCodeRecord, identityId: string): void {
    // An email verification begun under the card-form identity must not confirm onto the old device's,
    // and an address confirmed under another identity stays off it.
    const { emailVerification: _stale, verifiedEmail, ...rest } = pending
    const kept = pending.identityId === identityId ? { verifiedEmail } : {}
    this.approve({ ...rest, ...kept, identityId })
  }

  // A Pending code is never promoted: the fake reads ownership from status.
  completeNewest(clientId: string): void {
    const newest = this.deviceCodes
      .listByClient(clientId)
      .findLast((record) => record.status === DeviceCodeStatus.Approved)
    if (newest !== undefined) this.deviceCodes.save({ ...newest, status: DeviceCodeStatus.Completed })
  }
}
