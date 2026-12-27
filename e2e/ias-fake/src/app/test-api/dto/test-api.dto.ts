import { CardType } from '../../../common/store/identity.store.js'

export const CARD_TYPES: readonly CardType[] = Object.values(CardType)
export const DECISIONS = ['APPROVE', 'DECLINE'] as const
export const VERIFICATION_CHANNELS = ['COUNTER', 'LIVE_VIDEO', 'SEND_VIDEO'] as const
export const CREATE_ACCOUNT_STRING_FIELDS = [
  'surname',
  'givenName1',
  'givenName2',
  'givenName3',
  'gender',
  'cardAddressLine1',
  'cardAddressLine2',
  'cardAddressLine3',
  'cardAddressLine4',
  'postalCode',
  'groupingLabel',
] as const
export const CARD_EVENT_TYPES = ['SUSPEND', 'UNSUSPEND', 'CANCEL'] as const
export const GENDER_CODES = ['M', 'F', 'X', 'U'] as const
export const REGISTRATION_PROCESS_TYPES = ['RENEW_SERVICES_CARD', 'REPLACE_SERVICES_CARD'] as const
export const CARD_RENEWAL_STRING_FIELDS = [
  'surname',
  'givenName1',
  'givenName2',
  'givenName3',
  'gender',
  'cardAddressLine1',
  'cardAddressLine2',
  'cardAddressLine3',
  'cardAddressLine4',
  'postalCode',
] as const
export const ADDRESS_UPDATE_REQUIRED_FIELDS = ['cardAddressLine1', 'city', 'province', 'postalCode'] as const
export const ADDRESS_UPDATE_OPTIONAL_LINES = ['cardAddressLine2', 'cardAddressLine3', 'cardAddressLine4'] as const
/** Both decline comments are stored in a VARCHAR2(500) column. */
export const MAX_COMMENT_LENGTH = 500

/** 1 to 25 letters or digits, checked after trimming. */
export const REMEDY_NUMBER = /^[A-Za-z0-9]{1,25}$/
/** Seconds and an offset are required, fractional seconds are refused. */
export const EXPIRY_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})$/
/** A basic address shape. */
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/

export type DecisionName = (typeof DECISIONS)[number]
export type VerificationChannelName = (typeof VERIFICATION_CHANNELS)[number]
export type CreateAccountStringField = (typeof CREATE_ACCOUNT_STRING_FIELDS)[number]
export type CardEventTypeName = (typeof CARD_EVENT_TYPES)[number]
export type RegistrationProcessType = (typeof REGISTRATION_PROCESS_TYPES)[number]
export type CardRenewalStringField = (typeof CARD_RENEWAL_STRING_FIELDS)[number]
export type AddressUpdateRequiredField = (typeof ADDRESS_UPDATE_REQUIRED_FIELDS)[number]
export type AddressUpdateOptionalLine = (typeof ADDRESS_UPDATE_OPTIONAL_LINES)[number]

export type CreateCardIdentityRequest = Partial<Record<CreateAccountStringField, string>> & {
  cardType: CardType
}

export interface VerificationDecisionRequest {
  channel: VerificationChannelName
  decision: DecisionName
  userMessage?: string
  internalComment?: string
}

export interface ChangeCardStatusRequest {
  cardEventType: CardEventTypeName
}

export type CardRenewalRequest = Partial<Record<CardRenewalStringField, string>> & {
  /** YYYY-MM-DD. */
  cardExpiryDate: string
}

export interface CardRenewalResponse {
  csn: string
  registrationProcessType: RegistrationProcessType
}

export type AddressUpdateRequest = Record<AddressUpdateRequiredField, string> &
  Partial<Record<AddressUpdateOptionalLine, string>> & {
    /** YYYY-MM-DD. */
    cardAddressEffectiveDate?: string
  }

export interface AddressUpdateResponse {
  csn: string
  incomingAddressUpdateId: number
  status: 'Received'
}

export interface CreateCardIdentityResponse {
  csn: string
  birthDate: string
  transactionId: string
}

export interface SetMobileAppExpiryResponse {
  expiryDate: string
}

export interface VerifyResponse {
  status: 'VERIFIED' | 'DECLINED'
}

export interface OAuth2TokenResponse {
  access_token: string
  token_type: 'Bearer'
  expires_in: number
  scope: string
}
