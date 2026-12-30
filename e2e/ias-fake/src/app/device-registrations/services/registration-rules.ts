import { ClientRegistration, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus } from '../../../common/store/device-code.store.js'

const REGISTERED = new Set([DeviceCodeStatus.Approved, DeviceCodeStatus.Completed])

export type RegisteredCode = DeviceCodeRecord & { status: DeviceCodeStatus.Approved | DeviceCodeStatus.Completed }

export type DecidableCode = DeviceCodeRecord & {
  status: DeviceCodeStatus.Pending | DeviceCodeStatus.Approved | DeviceCodeStatus.Denied
}

export const isRegistered = (record: DeviceCodeRecord | undefined): record is RegisteredCode =>
  record !== undefined && REGISTERED.has(record.status)

// Approved and Denied stay re-decidable, so a test can change its mind.
export const isDecidable = (record: DeviceCodeRecord | undefined): record is DecidableCode =>
  record !== undefined && record.status !== DeviceCodeStatus.Completed

/** Any Pending code qualifies, including a card-form one: the app reuses a stored device code on a rescan. */
export const isRegistrable = (
  record: DeviceCodeRecord | undefined,
  clientId: string,
  now: Date
): record is DeviceCodeRecord =>
  record?.clientId === clientId &&
  record.status === DeviceCodeStatus.Pending &&
  record.expiresAt.getTime() > now.getTime()

/**
 * The newest Approved or Completed code that has an identity: a transfer code has none until an attestation approves
 * it, and must not hide the identity the client enrolled under. Shared by every reader of which identity a device
 * belongs to.
 */
export const registeredIdentityId = (clientCodes: DeviceCodeRecord[]): string | undefined =>
  clientCodes.findLast((record) => isRegistered(record) && record.identityId !== undefined)?.identityId

// An Activated app whose expiry has passed counts as Expired, as the account page and the id_token read it.
export const effectiveStatus = (client: ClientRegistration, now: Date): MobileAppStatus => {
  const { status = MobileAppStatus.Activated, expiresAt } = client.mobileApp ?? {}
  const lapsed = expiresAt !== undefined && expiresAt.getTime() <= now.getTime()
  return status === MobileAppStatus.Activated && lapsed ? MobileAppStatus.Expired : status
}

export const isActivated = (client: ClientRegistration | undefined, now: Date): boolean =>
  client !== undefined && effectiveStatus(client, now) === MobileAppStatus.Activated
