import { BadRequestException, Injectable } from '@nestjs/common'
import type { Request } from 'express'
import { randomInt, randomUUID } from 'node:crypto'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { CardStatus, CardType, Identity, IdentityStore } from '../../../common/store/identity.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { CardFields } from '../dto/barcodes-request.dto.js'
import type {
  DeviceAuthorizationError,
  DeviceAuthorizationResponse,
  TransferAuthorizationResponse,
  VideoServiceHours,
} from '../dto/device-authorization-response.dto.js'
import { barcodeCardFields } from './barcode-request.js'
import { nonBcscIdentity } from './non-bcsc-identity.js'
import { invalidParameter, isCalendarDate, text } from './request-fields.js'
import { supersededCardError } from './superseded-card.js'

const EXPIRES_IN_SECONDS = 604_800
const USER_CODE_LENGTH = 8
// No I, O or digits, so a code is easy to read and type.
const USER_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DEFAULT_VERIFICATION_OPTIONS = 'back_check counter'
const TRANSFER_VERIFICATION_OPTIONS = 'self' as const
const VIDEO_CALL = 'video_call'
// Discovery advertises the same path as evidence_endpoint.
const EVIDENCE_PATH = '/evidence'
const VIDEO_SERVICE_HOURS: VideoServiceHours = {
  time_zone: 'America/Vancouver',
  regular_service_periods: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].map((day) => ({
    start_day: day,
    end_day: day,
    start_time: '07:30',
    end_time: '17:00',
  })),
  service_unavailable_periods: [],
}
const PHOTO_PROCESS = 'IDIM L3 Remote BCSC Photo Identity Verification'
const NON_PHOTO_PROCESS = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const NON_BCSC_PROCESS = 'IDIM L3 Remote Non-BCSC Identity Verification'

const PROCESS_BY_CARD_TYPE: Record<CardType, string> = {
  [CardType.Combo]: PHOTO_PROCESS,
  [CardType.Standalone]: PHOTO_PROCESS,
  [CardType.NonPhoto]: NON_PHOTO_PROCESS,
  [CardType.NA]: NON_BCSC_PROCESS,
}

type RequestContext = { req: Request; clientId: string; now: Date }
type AuthorizationRequest = RequestContext & { fields: Record<string, unknown> }

enum RequestForm {
  Card = 'card',
  NonBcsc = 'non-bcsc',
  Transfer = 'transfer',
}

// A transfer request has no marker of its own: it sends no hint and no card field.
// A present id_token_hint wins, so a hint sent with a card field reaches the non-BCSC refusal.
const requestFormOf = (fields: Record<string, unknown>): RequestForm => {
  if (text(fields.id_token_hint)) return RequestForm.NonBcsc
  if (hasCardField(fields)) return RequestForm.Card
  return RequestForm.Transfer
}

const hasCardField = (fields: Record<string, unknown>): boolean =>
  text(fields.card_serial_number) !== undefined || text(fields.birth_date) !== undefined

const cardNotFound = (): DeviceAuthorizationError => ({
  error: 'invalid_request',
  error_description: 'card_not_found',
})

// An Activated card has no error.
const CARD_STATUS_ERROR: Partial<Record<CardStatus, string>> = {
  [CardStatus.Suspended]: 'card_inactive',
  [CardStatus.Deactivated]: 'card_cancelled',
}

const holdsCard = (identity: Identity, birthDate: string): boolean =>
  identity.cardType !== CardType.NA && identity.birthdate === birthDate

const maskEmail = (email: string): string | undefined => {
  const parts = email.split('@')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined
  const [local, rest] = parts
  const domain = `@${rest}`
  if (local.length < 4) return `****${domain}`
  return `${local[0]}${'*'.repeat(local.length - 2)}${local.at(-1)}${domain}`
}

const userCode = (): string =>
  Array.from({ length: USER_CODE_LENGTH }, () => USER_CODE_CHARS[randomInt(USER_CODE_CHARS.length)]).join('')

@Injectable()
export class DeviceAuthorizationService {
  constructor(
    private readonly identities: IdentityStore,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly publicUrls: PublicUrlService,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  authorize(
    req: Request,
    body: Record<string, unknown> | undefined,
    now = new Date()
  ): DeviceAuthorizationResponse | TransferAuthorizationResponse {
    const fields = body ?? {}
    const clientId = text(fields.client_id)
    if (!clientId) throw new BadRequestException(invalidParameter())

    return this.authorizeForm({ req, clientId, fields, now })
  }

  authorizeBarcodes(req: Request, clientId: string, body: unknown, now = new Date()): DeviceAuthorizationResponse {
    const identity = this.cardHolder(barcodeCardFields(body))
    return this.register({ req, clientId, now }, identity)
  }

  private authorizeForm(request: AuthorizationRequest): DeviceAuthorizationResponse | TransferAuthorizationResponse {
    switch (requestFormOf(request.fields)) {
      case RequestForm.Card:
        return this.authorizeCard(request)
      case RequestForm.NonBcsc:
        return this.authorizeNonBcsc(request)
      case RequestForm.Transfer:
        return this.authorizeTransfer(request)
    }
  }

  // The new device of an account transfer has no identity until an attestation links it to the old device's.
  private authorizeTransfer({ clientId, now }: AuthorizationRequest): TransferAuthorizationResponse {
    const record = this.pendingRecord(clientId, undefined, now)
    this.deviceCodes.save(record)
    return {
      device_code: record.deviceCode,
      user_code: record.userCode,
      expires_in: EXPIRES_IN_SECONDS,
      verification_options: TRANSFER_VERIFICATION_OPTIONS,
    }
  }

  private authorizeCard(request: AuthorizationRequest): DeviceAuthorizationResponse {
    return this.register(request, this.cardHolder(this.cardFields(request.fields)))
  }

  private authorizeNonBcsc(request: AuthorizationRequest): DeviceAuthorizationResponse {
    const identity = this.nonBcscApplicant(request.fields)
    const response = this.register(request, identity)
    this.identities.save(identity)
    return response
  }

  private nonBcscApplicant(fields: Record<string, unknown>): Identity {
    const hint = text(fields.id_token_hint)
    const identity = hint && !hasCardField(fields) ? nonBcscIdentity(hint, randomUUID()) : undefined
    if (!identity) throw new BadRequestException(invalidParameter())
    return identity
  }

  private cardHolder(card: CardFields): Identity {
    const identity = this.findIdentity(card)
    this.requireActiveCard(identity)
    return identity
  }

  // Everything that can throw is built before the first write, so a failure leaves the stores as they were.
  private register(context: RequestContext, identity: Identity): DeviceAuthorizationResponse {
    const record = this.pendingRecord(context.clientId, identity, context.now)
    const response = this.response(context.req, identity, record)
    this.deviceCodes.save(record)
    return response
  }

  private cardFields(fields: Record<string, unknown>): CardFields {
    const csn = text(fields.card_serial_number)
    const birthDate = text(fields.birth_date)
    if (!csn || !birthDate) throw new BadRequestException(invalidParameter())
    if (!isCalendarDate(birthDate)) throw new BadRequestException(invalidParameter())
    return { csn, birthDate }
  }

  private findIdentity(card: CardFields): Identity {
    const csn = card.csn.toUpperCase()
    const identity = this.identities.getByCsn(csn)
    if (identity && holdsCard(identity, card.birthDate)) return identity
    const superseded = identity ? undefined : supersededCardError(this.identities.list(), { ...card, csn })
    throw new BadRequestException(superseded ?? cardNotFound())
  }

  private requireActiveCard(identity: Identity): void {
    const reason = CARD_STATUS_ERROR[identity.card?.status ?? CardStatus.Activated]
    if (reason !== undefined) throw new BadRequestException({ error: 'invalid_request', error_description: reason })
  }

  private pendingRecord(clientId: string, identity: Identity | undefined, now: Date): DeviceCodeRecord {
    return {
      deviceCode: randomUUID(),
      userCode: userCode(),
      clientId,
      identityId: identity?.id,
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date(now.getTime() + EXPIRES_IN_SECONDS * 1000),
    }
  }

  private response(req: Request, identity: Identity, record: DeviceCodeRecord): DeviceAuthorizationResponse {
    const verifiedEmail = this.maskedEmail(record.clientId, identity)
    const verificationOptions = identity.verificationOptions ?? DEFAULT_VERIFICATION_OPTIONS
    return {
      device_code: record.deviceCode,
      user_code: record.userCode,
      ...(verifiedEmail ? { verified_email: verifiedEmail } : {}),
      expires_in: EXPIRES_IN_SECONDS,
      verification_options: verificationOptions,
      process: PROCESS_BY_CARD_TYPE[identity.cardType],
      evidence_upload_uri: this.publicUrls.urlFor(req, EVIDENCE_PATH),
      ...(verificationOptions.split(' ').includes(VIDEO_CALL) ? { video_service_hours: VIDEO_SERVICE_HOURS } : {}),
    }
  }

  private maskedEmail(clientId: string, identity: Identity): string | undefined {
    const email = this.registrations.confirmedEmail(clientId, identity)?.trim()
    return email ? maskEmail(email) : undefined
  }
}
