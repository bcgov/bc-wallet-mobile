import { MAX_CLOCK_SKEW_MS } from '@/constants'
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

// `expiresAt` is server time, and the app already accepts a device clock up to MAX_CLOCK_SKEW_MS off it, so a
// live request must not be dropped early by that much. Fixed: the API client's measured skew is cleared in the background.
export const PAIRING_EXPIRY_LEEWAY_MS = MAX_CLOCK_SKEW_MS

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
