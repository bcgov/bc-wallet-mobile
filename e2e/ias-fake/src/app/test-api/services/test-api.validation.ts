import { BadRequestException } from '@nestjs/common'

import { CardType } from '../../../common/store/identity.store.js'
import { isRecord } from '../../../common/type-guards/is-record.js'
import {
  ADDRESS_UPDATE_OPTIONAL_LINES,
  ADDRESS_UPDATE_REQUIRED_FIELDS,
  AddressUpdateRequest,
  CARD_EVENT_TYPES,
  CARD_RENEWAL_STRING_FIELDS,
  CARD_TYPES,
  CardRenewalRequest,
  ChangeCardStatusRequest,
  CREATE_ACCOUNT_STRING_FIELDS,
  CreateCardIdentityRequest,
  DECISIONS,
  EMAIL_SHAPE,
  EXPIRY_DATE_TIME,
  GENDER_CODES,
  MAX_COMMENT_LENGTH,
  REMEDY_NUMBER,
  VERIFICATION_CHANNELS,
  VerificationDecisionRequest,
} from '../dto/test-api.dto.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'

const MIN_BIRTH_DATE = '1900-01-01'
const DEFAULT_AGE_FROM = 16
const DEFAULT_AGE_TO = 80
const MAX_AGE = 120

export interface AgeRange {
  from: number
  to: number
}

export interface ValidCreateAccount {
  request: CreateCardIdentityRequest
  /** The birth date as sent, or the age range to generate one in. */
  birth: string | AgeRange
}

const invalid = (message: string) => new BadRequestException({ error: 'invalid_request', message })

const requireBody = (body: unknown): Record<string, unknown> => {
  if (!isRecord(body)) throw invalid('the body must be a JSON object')
  return body
}

const requireOneOf = <T extends string>(body: Record<string, unknown>, name: string, allowed: readonly T[]): T => {
  const value = body[name]
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw invalid(`${name} is required and must be one of ${allowed.join(', ')}`)
  }
  return value as T
}

const optionalInteger = (body: Record<string, unknown>, name: string): number | undefined => {
  const value = body[name]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value)) throw invalid(`${name} must be an integer`)
  return value
}

const isUtcDay = (date: Date, year: number, month: number, day: number): boolean =>
  date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day

const isCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  return isUtcDay(new Date(Date.UTC(year, month - 1, day)), year, month, day)
}

export const todayUtc = (now: Date): string => now.toISOString().slice(0, 10)

const validateBirthDate = (value: unknown, now: Date): string => {
  if (typeof value !== 'string' || !isCalendarDate(value)) throw invalid('birthDate must be a date as YYYY-MM-DD')
  if (value < MIN_BIRTH_DATE || value > todayUtc(now)) {
    throw invalid(`birthDate must be from ${MIN_BIRTH_DATE} to today`)
  }
  return value
}

const isAgeRangeInvalid = ({ from, to }: AgeRange): boolean => from < 0 || to > MAX_AGE || from > to

const validateAges = (sentFrom: number | undefined, sentTo: number | undefined): AgeRange => {
  const range = { from: sentFrom ?? DEFAULT_AGE_FROM, to: sentTo ?? DEFAULT_AGE_TO }
  if (isAgeRangeInvalid(range)) {
    throw invalid(`ageFrom and ageTo must satisfy 0 <= ageFrom <= ageTo <= ${MAX_AGE}`)
  }
  return range
}

export const validateCreateAccount = (body: unknown, now: Date): ValidCreateAccount => {
  const raw = requireBody(body)
  const cardType = requireOneOf(raw, 'cardType', CARD_TYPES)
  // The e2e client reads the csn, and an NA identity has none.
  if (cardType === CardType.NA)
    throw invalid('cardType NA is not supported: the identity would have no card serial number')

  const request: CreateCardIdentityRequest = { cardType }
  for (const field of CREATE_ACCOUNT_STRING_FIELDS) {
    const value = raw[field]
    if (value === undefined) continue
    if (typeof value !== 'string') throw invalid(`${field} must be a string`)
    request[field] = value
  }

  // Integer checks apply even when birthDate is sent; the range only matters when generating.
  const ageFrom = optionalInteger(raw, 'ageFrom')
  const ageTo = optionalInteger(raw, 'ageTo')
  if (raw.birthDate !== undefined) {
    return { request, birth: validateBirthDate(raw.birthDate, now) }
  }
  return { request, birth: validateAges(ageFrom, ageTo) }
}

const validateComment = (
  body: Record<string, unknown>,
  name: 'userMessage' | 'internalComment'
): string | undefined => {
  const value = body[name]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw invalid(`${name} must be a string`)
  if (value.length > MAX_COMMENT_LENGTH) throw invalid(`${name} must be at most ${MAX_COMMENT_LENGTH} characters`)
  return value
}

const isBlank = (comment: string | undefined): boolean => !comment?.trim()

const isDeclineWithoutComments = ({ decision, userMessage, internalComment }: VerificationDecisionRequest): boolean =>
  decision === 'DECLINE' && (isBlank(userMessage) || isBlank(internalComment))

export const validateDecision = (body: unknown): VerificationDecisionRequest => {
  const raw = requireBody(body)
  const channel = requireOneOf(raw, 'channel', VERIFICATION_CHANNELS)
  const decision = requireOneOf(raw, 'decision', DECISIONS)
  const userMessage = validateComment(raw, 'userMessage')
  const internalComment = validateComment(raw, 'internalComment')
  const request = { channel, decision, userMessage, internalComment }
  if (isDeclineWithoutComments(request)) {
    throw invalid('a DECLINE needs a non-blank userMessage and internalComment')
  }
  return request
}

export const validateMobileAppStatus = (body: unknown): void => {
  const reason = requireBody(body).reason
  if (typeof reason !== 'string' || !REMEDY_NUMBER.test(reason.trim())) {
    throw invalid('reason is required and must be a remedy number of 1 to 25 letters or digits')
  }
}

// The widest offset a time zone may have: 18 hours.
const MAX_OFFSET_MINUTES = 18 * 60

const offsetMinutes = (zone: string): number | undefined => {
  if (zone === 'Z') return 0
  const minutes = Number(zone.slice(4, 6))
  const total = Number(zone.slice(1, 3)) * 60 + minutes
  if (minutes > 59 || total > MAX_OFFSET_MINUTES) return undefined
  return zone.startsWith('-') ? -total : total
}

const isClockTimeOutOfRange = (hour: number, minute: number, second: number): boolean =>
  hour > 23 || minute > 59 || second > 59

const parseExpiry = (value: string): Date | undefined => {
  const parts = EXPIRY_DATE_TIME.exec(value)
  if (parts === null) return undefined
  const [year, month, day, hour, minute, second] = parts.slice(1, 7).map(Number)
  // There is no year 0.
  if (year < 1 || isClockTimeOutOfRange(hour, minute, second)) return undefined
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, 0)
  if (!isUtcDay(date, year, month, day)) return undefined
  const offset = offsetMinutes(parts[7])
  return offset === undefined ? undefined : new Date(date.getTime() - offset * 60_000)
}

export interface ValidMobileAppExpiry {
  /** As sent, except that a zero offset is written `Z`. */
  expiryDate: string
  expiresAt: Date
}

export const validateMobileAppExpiry = (body: unknown): ValidMobileAppExpiry => {
  const value = requireBody(body).expiryDate
  const expiresAt = typeof value === 'string' ? parseExpiry(value) : undefined
  if (typeof value !== 'string' || expiresAt === undefined) {
    throw invalid('expiryDate is required and must be a date-time as YYYY-MM-DDTHH:mm:ss with Z or an offset')
  }
  return { expiryDate: value.replace(/[+-]00:00$/, 'Z'), expiresAt }
}

export const validateEmailCompletion = (body: unknown): string => {
  const expected = requireBody(body).expectedEmailAddress
  if (typeof expected !== 'string' || !EMAIL_SHAPE.test(expected.trim())) {
    throw invalid('expectedEmailAddress is required and must be an email address')
  }
  return expected.trim()
}

export const validateCardStatus = (body: unknown): ChangeCardStatusRequest => ({
  cardEventType: requireOneOf(requireBody(body), 'cardEventType', CARD_EVENT_TYPES),
})

const optionalDate = (body: Record<string, unknown>, name: string): string | undefined => {
  const value = body[name]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !isCalendarDate(value)) throw invalid(`${name} must be a date as YYYY-MM-DD`)
  return value
}

const requireText = (body: Record<string, unknown>, name: string): string => {
  const value = body[name]
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(`${name} is required and must be a non-blank string`)
  }
  return value
}

const optionalString = (body: Record<string, unknown>, name: string): string | undefined => {
  const value = body[name]
  if (value !== undefined && typeof value !== 'string') throw invalid(`${name} must be a string`)
  return value
}

const isUnusable = (value: string | undefined): boolean => value?.trim() === ''

const isUnknownGender = (gender: string | undefined): boolean =>
  gender !== undefined && !(GENDER_CODES as readonly string[]).includes(gender)

/**
 * A wrong JSON type or a malformed date answers `{error, message}`; a missing date, a blank attribute and an
 * unknown gender answer an empty 400.
 */
export const validateCardRenewal = (body: unknown): CardRenewalRequest => {
  const raw = requireBody(body)
  const cardExpiryDate = optionalDate(raw, 'cardExpiryDate')
  const sent = CARD_RENEWAL_STRING_FIELDS.map((field) => [field, optionalString(raw, field)] as const)
  const refused = cardExpiryDate === undefined || sent.some(([, value]) => isUnusable(value))
  if (refused || isUnknownGender(raw.gender as string | undefined)) throw new EmptyBodyException(400)

  const request: CardRenewalRequest = { cardExpiryDate }
  for (const [field, value] of sent) if (value !== undefined) request[field] = value
  return request
}

export const validateAddressUpdate = (body: unknown): AddressUpdateRequest => {
  const raw = requireBody(body)
  const [cardAddressLine1, city, province, postalCode] = ADDRESS_UPDATE_REQUIRED_FIELDS.map((field) =>
    requireText(raw, field)
  )
  const request: AddressUpdateRequest = { cardAddressLine1, city, province, postalCode }
  for (const line of ADDRESS_UPDATE_OPTIONAL_LINES) {
    if (raw[line] === undefined) continue
    if (typeof raw[line] !== 'string') throw invalid(`${line} must be a string`)
    request[line] = raw[line]
  }
  const effectiveDate = optionalDate(raw, 'cardAddressEffectiveDate')
  if (effectiveDate !== undefined) request.cardAddressEffectiveDate = effectiveDate
  return request
}
