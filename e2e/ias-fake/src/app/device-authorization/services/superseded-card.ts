import type { CardIssueEvent, Identity } from '../../../common/store/identity.store.js'
import type { CardFields } from '../dto/barcodes-request.dto.js'
import type { DeviceAuthorizationError } from '../dto/device-authorization-response.dto.js'

// Keyed by the event that issued the card's direct successor.
const SUPERSEDED_ERROR: Record<CardIssueEvent, string> = { Renewal: 'card_renewed', Replace: 'card_replaced' }

/** The error for a serial a later card replaced; undefined when no persona with that birthdate held it. */
export const supersededCardError = (
  identities: readonly Identity[],
  card: CardFields
): DeviceAuthorizationError | undefined => {
  for (const identity of identities) {
    if (identity.birthdate !== card.birthDate) continue
    const retired = identity.card?.supersededSerials?.find(({ csn }) => csn === card.csn)
    if (retired) return { error: 'invalid_request', error_description: SUPERSEDED_ERROR[retired.event] }
  }
  return undefined
}
