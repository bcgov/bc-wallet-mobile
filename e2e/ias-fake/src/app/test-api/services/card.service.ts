import { Injectable } from '@nestjs/common'
import { randomInt } from 'node:crypto'

import { DeviceCodeStore } from '../../../common/store/device-code.store.js'
import {
  CardState,
  CardStatus,
  IdentityStore,
  type CardIssueEvent,
  type Identity,
} from '../../../common/store/identity.store.js'
import type {
  AddressUpdateRequest,
  AddressUpdateResponse,
  CardEventTypeName,
  CardRenewalRequest,
  CardRenewalResponse,
  RegistrationProcessType,
} from '../dto/test-api.dto.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import { freshCsn, isCsnIssued } from './card-identity.js'
import { MobileAppService } from './mobile-app.service.js'
import { todayUtc, validateAddressUpdate, validateCardRenewal, validateCardStatus } from './test-api.validation.js'

type GivenNames = NonNullable<CardState['printedGivenNames']>

const NEXT_STATUS: Record<CardStatus, Partial<Record<CardEventTypeName, CardStatus>>> = {
  [CardStatus.Activated]: { SUSPEND: CardStatus.Suspended, CANCEL: CardStatus.Deactivated },
  [CardStatus.Suspended]: { UNSUSPEND: CardStatus.Activated, CANCEL: CardStatus.Deactivated },
  [CardStatus.Deactivated]: {},
}

const ISSUE_EVENT: Record<RegistrationProcessType, CardIssueEvent> = {
  RENEW_SERVICES_CARD: 'Renewal',
  REPLACE_SERVICES_CARD: 'Replace',
}

// An id below 2^31, which also fits the int64 the spec names.
const MAX_UPDATE_ID = 2 ** 31

const refuse = (): never => {
  throw new EmptyBodyException(400)
}

const statusOf = (identity: Identity): CardStatus => identity.card?.status ?? CardStatus.Activated

const isAllowedExpiry = (sent: string, stored: string | undefined, now: Date): boolean =>
  sent === stored || (sent > todayUtc(now) && (stored === undefined || sent > stored))

const processFor = (identity: Identity, request: CardRenewalRequest, now: Date): RegistrationProcessType => {
  const status = statusOf(identity)
  if (status === CardStatus.Suspended || !isAllowedExpiry(request.cardExpiryDate, identity.card?.expiry, now)) {
    return refuse()
  }
  const isSameExpiry = request.cardExpiryDate === identity.card?.expiry
  return status === CardStatus.Activated && isSameExpiry ? 'REPLACE_SERVICES_CARD' : 'RENEW_SERVICES_CARD'
}

const printedGivenNames = (identity: Identity, request: CardRenewalRequest): GivenNames => {
  const [second, third] = identity.card?.printedGivenNames ?? [identity.middleNames || undefined]
  return [request.givenName2 ?? second, request.givenName3 ?? third]
}

const printedAddress = (identity: Identity, request: CardRenewalRequest): Identity['address'] => ({
  ...(identity.card?.printedAddress ?? identity.address),
  ...(request.cardAddressLine1 === undefined ? {} : { streetAddress: request.cardAddressLine1 }),
  ...(request.postalCode === undefined ? {} : { postalCode: request.postalCode }),
})

interface IssuedCard {
  csn: string
  process: RegistrationProcessType
  now: Date
}

/** The persona as the new card leaves it: sent values replace the current ones, and the printed address becomes the account's. */
const renewedIdentity = (
  identity: Identity & { csn: string },
  request: CardRenewalRequest,
  { csn, process, now }: IssuedCard
): Identity => {
  const givenNames = printedGivenNames(identity, request)
  const middleNames = givenNames.filter((name) => name !== undefined).join(' ')
  const address = printedAddress(identity, request)
  return {
    ...identity,
    csn,
    givenName: request.givenName1 ?? identity.givenName,
    familyName: request.surname ?? identity.familyName,
    ...(middleNames === '' ? {} : { middleNames }),
    ...(request.gender === undefined ? {} : { gender: request.gender }),
    address: { ...address },
    card: {
      status: CardStatus.Activated,
      expiry: request.cardExpiryDate,
      issueEvent: { type: ISSUE_EVENT[process], at: now },
      printedAddress: address,
      printedGivenNames: givenNames,
      supersededSerials: [
        ...(identity.card?.supersededSerials ?? []),
        { csn: identity.csn, event: ISSUE_EVENT[process] },
      ],
    },
  }
}

/** The account address from an address update; the country stays. */
const updatedAddress = (identity: Identity, request: AddressUpdateRequest): Identity['address'] => ({
  ...identity.address,
  streetAddress: request.cardAddressLine1.trim(),
  locality: request.city.trim(),
  region: request.province.trim(),
  postalCode: request.postalCode.trim(),
})

@Injectable()
export class CardService {
  constructor(
    private readonly identities: IdentityStore,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly mobileApp: MobileAppService
  ) {}

  changeStatus(usercode: string, body: unknown): void {
    const { cardEventType } = validateCardStatus(body)
    const identity = this.cardHolder(usercode)
    const status = NEXT_STATUS[statusOf(identity)][cardEventType] ?? refuse()
    this.identities.save({ ...identity, card: { ...identity.card, status } })
  }

  /** Everything is prepared before the first write, so a refusal or a failure leaves no partial change. */
  renew(usercode: string, body: unknown, now: Date = new Date()): CardRenewalResponse {
    const request = validateCardRenewal(body)
    const identity = this.cardHolder(usercode)
    const process = processFor(identity, request, now)
    const csn = freshCsn((candidate) => isCsnIssued(this.identities.list(), candidate))
    const renewed = renewedIdentity(identity, request, { csn, process, now })
    const suspendedApps = this.mobileApp.suspendedAppsOf(identity.id)

    this.identities.save(renewed)
    suspendedApps.forEach((client) => this.mobileApp.activate(client))
    return { csn, registrationProcessType: process }
  }

  updateAddress(csn: string, body: unknown): AddressUpdateResponse {
    const request = validateAddressUpdate(body)
    const serial = csn.trim().toUpperCase()
    const identity = serial === '' ? undefined : this.identities.getByCsn(serial)
    if (identity === undefined) return refuse()

    this.identities.save({
      ...identity,
      address: updatedAddress(identity, request),
      card: { ...identity.card, printedAddress: identity.card?.printedAddress ?? identity.address },
    })
    return { csn: serial, incomingAddressUpdateId: randomInt(1, MAX_UPDATE_ID), status: 'Received' }
  }

  // Any registration status qualifies and the client need not be registered.
  private cardHolder(usercode: string): Identity & { csn: string } {
    const record = this.deviceCodes.getByUserCode(usercode)
    const identity = record?.identityId === undefined ? undefined : this.identities.get(record.identityId)
    return identity?.csn === undefined ? refuse() : { ...identity, csn: identity.csn }
  }
}
