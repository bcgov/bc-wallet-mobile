import type { Resettable } from './resettable.js'

export enum MobileAppStatus {
  Activated = 'Activated',
  Suspended = 'Suspended',
  Expired = 'Expired',
}

export interface MobileAppState {
  status: MobileAppStatus
  /** Set by the test API; absent means the credential expires with the grant. */
  expiresAt?: Date
  /** When the test API expired the app; the id_token reports it as the latest event. */
  expiredAt?: Date
}

export interface ClientRegistration {
  clientId: string
  registrationAccessToken: string
  /** Client metadata as registered (RFC 7591 fields, echoed back on registration). */
  metadata: Record<string, unknown>
  /** The device's public JWKS; tokens are encrypted to keys[0]. */
  jwks: { keys: Record<string, unknown>[] }
  createdAt: Date
  /** The paired app's account state, driven by the test API; absent means Activated. */
  mobileApp?: MobileAppState
  /** Set by the control API; absent means the default refresh-token lifetime. */
  refreshTokenSeconds?: number
}

/** Abstract class so it doubles as the DI token: inject `ClientStore` by type. */
export abstract class ClientStore implements Resettable {
  abstract get(clientId: string): ClientRegistration | undefined
  abstract save(registration: ClientRegistration): void
  abstract delete(clientId: string): boolean
  abstract list(): ClientRegistration[]
  abstract resetAll(): void
  abstract reset(clientId: string): void
}

export class InMemoryClientStore extends ClientStore {
  private readonly clients = new Map<string, ClientRegistration>()

  get(clientId: string) {
    return this.clients.get(clientId)
  }

  save(registration: ClientRegistration) {
    this.clients.set(registration.clientId, registration)
  }

  delete(clientId: string) {
    return this.clients.delete(clientId)
  }

  list() {
    return [...this.clients.values()]
  }

  resetAll() {
    this.clients.clear()
  }

  reset(clientId: string) {
    this.clients.delete(clientId)
  }
}
