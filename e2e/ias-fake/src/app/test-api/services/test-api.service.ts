import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'

import { Identity, IdentityStore } from '../../../common/store/identity.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import { EmailVerificationService } from '../../evidence/services/email-verification.service.js'
import { DecisionOutcome, VerificationService } from '../../evidence/services/verification.service.js'
import type {
  CreateCardIdentityRequest,
  CreateCardIdentityResponse,
  OAuth2TokenResponse,
  VerifyResponse,
} from '../dto/test-api.dto.js'
import { EmptyBodyException } from '../filters/empty-body.filter.js'
import {
  cardExpiryFor,
  freshCsn,
  isCsnIssued,
  randomBirthdate,
  randomGender,
  randomGivenName,
  randomLocation,
  randomPostalCode,
  randomStreet,
  randomSurname,
  verificationOptionsFor,
} from './card-identity.js'
import { validateCreateAccount, validateDecision, validateEmailCompletion } from './test-api.validation.js'

const DEFAULT_TOKEN_SCOPE = 'test-idv-accounts test-idv-verify'
const DUMMY_ACCESS_TOKEN = 'ias-fake-test-api-token'
const TOKEN_LIFETIME_SECONDS = 3600

@Injectable()
export class TestApiService {
  constructor(
    private readonly identities: IdentityStore,
    private readonly registrations: DeviceRegistrationsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly verifications: VerificationService
  ) {}

  createAccount(body: unknown, now: Date = new Date()): CreateCardIdentityResponse {
    const { request, birth } = validateCreateAccount(body, now)
    const birthdate = typeof birth === 'string' ? birth : randomBirthdate(birth.from, birth.to, now)
    const csn = freshCsn((candidate) => isCsnIssued(this.identities.list(), candidate))
    this.identities.save(this.buildIdentity(request, csn, birthdate, now))
    return { csn, birthDate: birthdate, transactionId: randomUUID() }
  }

  decide(usercode: string, body: unknown): VerifyResponse {
    const { channel, decision, userMessage } = validateDecision(body)
    if (channel === 'LIVE_VIDEO') throw new EmptyBodyException(501)

    const approved = decision === 'APPROVE'
    const outcome =
      channel === 'SEND_VIDEO'
        ? this.verifications.decideForUserCode(usercode, { approved, statusMessage: userMessage })
        : this.decideAtCounter(usercode, approved, userMessage)
    if (outcome === 'not-found') throw new EmptyBodyException(400)
    return { status: approved ? 'VERIFIED' : 'DECLINED' }
  }

  /** The address is a match guard and is never echoed: not in the error, and not in a log line. */
  completeEmailVerification(usercode: string, body: unknown): void {
    const expected = validateEmailCompletion(body)
    const outcome = this.emailVerification.completeForUserCode(usercode, expected)
    if (outcome === 'not-found') throw new EmptyBodyException(404)
    if (outcome === 'email-mismatch') throw new EmptyBodyException(409)
  }

  issueToken(body: unknown): OAuth2TokenResponse {
    const scope = typeof body === 'object' && body !== null ? (body as { scope?: unknown }).scope : undefined
    return {
      access_token: DUMMY_ACCESS_TOKEN,
      token_type: 'Bearer',
      expires_in: TOKEN_LIFETIME_SECONDS,
      scope: typeof scope === 'string' && scope !== '' ? scope : DEFAULT_TOKEN_SCOPE,
    }
  }

  private decideAtCounter(userCode: string, approved: boolean, userMessage: string | undefined): DecisionOutcome {
    const record = this.registrations.decidableCode(userCode)
    if (record === undefined) return 'not-found'
    if (approved) this.registrations.approve(record)
    else this.registrations.decline(record, userMessage)
    return 'decided'
  }

  private buildIdentity(request: CreateCardIdentityRequest, csn: string, birthdate: string, now: Date): Identity {
    const printedGivenNames: [string, string | undefined] = [
      request.givenName2 ?? randomGivenName(),
      request.givenName3,
    ]
    const middleNames = printedGivenNames.filter((name) => name !== undefined).join(' ')
    const verificationOptions = verificationOptionsFor(request.cardType, birthdate, now)
    const address = {
      streetAddress: request.cardAddressLine1 ?? randomStreet(),
      postalCode: request.postalCode ?? randomPostalCode(),
      ...randomLocation(),
    }
    return {
      id: randomUUID(),
      cardType: request.cardType,
      csn,
      birthdate,
      givenName: request.givenName1 ?? randomGivenName(),
      familyName: request.surname ?? randomSurname(),
      middleNames,
      gender: request.gender ?? randomGender(),
      address,
      card: { expiry: cardExpiryFor(now), printedAddress: { ...address }, printedGivenNames },
      ...(verificationOptions ? { verificationOptions } : {}),
    }
  }
}
