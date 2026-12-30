import { type MobileAppState, MobileAppStatus } from '../../../common/store/client.store.js'
import { type CardIssueEvent, CardType, type Identity } from '../../../common/store/identity.store.js'
import type { IdentityClaims } from '../dto/id-token-claims.dto.js'

/** The card description for a card type, shared with userinfo; `NA` has none. */
export const CARD_TYPE: Record<CardType, IdentityClaims['bcsc_card_type']> = {
  [CardType.Standalone]: 'BC Services Card Photo',
  [CardType.Combo]: 'BC Services Card Combo',
  [CardType.NonPhoto]: 'BC Services Card Non-Photo',
  [CardType.NA]: undefined,
}

export type CardTypeDescription = NonNullable<(typeof CARD_TYPE)[CardType]>

const ACCOUNT_TYPE: Record<CardType, IdentityClaims['bcsc_account_type']> = {
  [CardType.Standalone]: 'BC Services Card with photo',
  [CardType.Combo]: 'BC Services Card with photo',
  [CardType.NonPhoto]: 'BC Services Card without photo',
  [CardType.NA]: 'Other - no BC Services Card',
}

const ISSUE_EVENT: Record<CardIssueEvent, Pick<IdentityClaims, 'bcsc_event' | 'bcsc_reason'>> = {
  Renewal: { bcsc_event: 'Renewal', bcsc_reason: 'Renewed by Card Renew' },
  Replace: { bcsc_event: 'Replace', bcsc_reason: 'Replaced by Card Replace' },
}

const latestEvent = (
  identity: Identity,
  statusDate: Date,
  mobileApp?: MobileAppState
): Pick<IdentityClaims, 'bcsc_event' | 'bcsc_reason' | 'bcsc_status_date'> => {
  const issued = identity.card?.issueEvent
  if (mobileApp?.status === MobileAppStatus.Expired) {
    return {
      bcsc_event: 'Expire',
      bcsc_reason: 'Expired by System',
      bcsc_status_date: Math.floor((mobileApp.expiredAt ?? statusDate).getTime() / 1000),
    }
  }
  if (issued !== undefined && issued.at.getTime() >= statusDate.getTime()) {
    return { ...ISSUE_EVENT[issued.type], bcsc_status_date: Math.floor(issued.at.getTime() / 1000) }
  }
  return {
    bcsc_event: 'Authorization',
    bcsc_reason: 'Approved by Agent',
    bcsc_status_date: Math.floor(statusDate.getTime() / 1000),
  }
}

export type DeviceTally = { count: number; limit: number }

/**
 * A missing value has no key, never null: a mononym has only family_name.
 * `statusDate` must stay constant across refreshes, or the app raises its "account updated" alert.
 */
export const identityClaims = (
  identity: Identity,
  statusDate: Date,
  devices: DeviceTally,
  mobileApp?: MobileAppState
): IdentityClaims => {
  const cardType = CARD_TYPE[identity.cardType]
  return {
    family_name: identity.familyName,
    ...(identity.givenName === '' ? {} : { given_name: identity.givenName }),
    ...(cardType === undefined ? {} : { bcsc_card_type: cardType }),
    bcsc_account_type: ACCOUNT_TYPE[identity.cardType],
    acr: identity.cardType === CardType.NonPhoto ? 2 : 3,
    ...latestEvent(identity, statusDate, mobileApp),
    bcsc_devices_count: devices.count,
    bcsc_max_devices: devices.limit,
    hasActivePersonCredential: false,
  }
}
