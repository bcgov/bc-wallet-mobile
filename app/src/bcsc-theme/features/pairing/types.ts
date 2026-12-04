import { BCSCScreens } from '../../types/navigators'

export type PairingPayload = {
  /** Service name to match against client metadata */
  serviceTitle: string
  /** The pairing/challenge code */
  pairingCode: string
  /** Source of the pairing request for debugging */
  source: 'deep-link' | 'fcm' | 'manual' | 'qr'
  /** Epoch ms at which the request stops being valid, allowing for {@link PAIRING_EXPIRY_LEEWAY_MS}. Absent for sources that do not expire. */
  expiresAt?: number
}

// `expiresAt` is server time, so a small device clock drift must not drop a live request. Fixed rather than the
// API client's measured skew, which is cleared in the background and re-read only after the return-to-foreground check.
export const PAIRING_EXPIRY_LEEWAY_MS = 60_000

export const isPairingExpired = (expiresAt: number | undefined): boolean =>
  expiresAt !== undefined && Date.now() >= expiresAt + PAIRING_EXPIRY_LEEWAY_MS

export type PairingNavigationEvent = {
  screen: typeof BCSCScreens.ServiceLogin
  params: {
    serviceTitle: string
    pairingCode: string
    fromAppSwitch?: boolean
  }
}

export type PairingNavigationListener = (event: PairingNavigationEvent) => void
export type PendingPairingListener = (hasPending: boolean) => void

export const pairingPayloadToServiceLoginParams = (payload: PairingPayload): PairingNavigationEvent['params'] => ({
  serviceTitle: payload.serviceTitle,
  pairingCode: payload.pairingCode,
  fromAppSwitch: payload.source === 'deep-link',
})
