import { randomUUID } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { AttestationStore } from '../../../common/store/attestation.store.js'
import { ClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { IdentityStore } from '../../../common/store/identity.store.js'
import { clientIdFromQuery } from '../../bearer-auth/client-selector.js'
import { requireLive } from '../../bearer-auth/errors/bearer-token.error.js'
import { BearerAuthService } from '../../bearer-auth/services/bearer-auth.service.js'
import { CryptoService } from '../../crypto/services/crypto.service.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { AttestationClaims, AttestationIssued } from '../dto/attestation.dto.js'
import { AttestationError } from '../errors/attestation.error.js'
import { requireEnrolled } from './attestation-callers.js'
import { readAttestation } from './attestation-claims.js'
import { type Form, readForm } from './attestation-form.js'

const ATTESTATION_SECONDS = 60
@Injectable()
export class AttestationService {
  constructor(
    private readonly clients: ClientStore,
    private readonly deviceCodes: DeviceCodeStore,
    private readonly identities: IdentityStore,
    private readonly bearer: BearerAuthService,
    private readonly attestations: AttestationStore,
    private readonly crypto: CryptoService,
    private readonly urls: PublicUrlService,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  /**
   * Links the new device's pending device code to the old device's identity. The signature is never verified.
   * Synchronous, with every check before the first write, so a refusal changes nothing and a QR is spent once.
   * @throws AttestationError 400 for any refused request.
   */
  approve(body: unknown, now = new Date()): void {
    const form = readForm(body)
    if (this.clients.get(form.client_id) === undefined) throw new AttestationError(400)
    const pending = this.pendingCode(form, now)
    const claims = readAttestation(form.attestation, now)
    const identityId = this.approverIdentity(claims)
    if (this.attestations.get(claims.approverClientId, claims.jti) !== undefined) throw new AttestationError(400)

    this.registrations.approveTransfer(pending, identityId)
    this.attestations.save({ approverClientId: claims.approverClientId, jti: claims.jti, clientId: form.client_id })
  }

  /**
   * The old device's poll: 200 once its QR has been used, and 404 before. It is read-only.
   * @throws BearerTokenError 401; AttestationError 400 when the caller's mobile app is not Activated (or has lapsed), 404 when unused.
   */
  status(req: Request, jti: string, now = new Date()): void {
    const { clientId } = requireLive(this.bearer.accessToken(req.headers.authorization))
    if (!this.registrations.isActivated(clientId, now)) throw new AttestationError(400)
    if (this.attestations.get(clientId, jti) === undefined) throw new AttestationError(404)
  }

  /**
   * Mints the QR JWT the app's old device would, for a client the caller names. Creates no client or persona.
   * @throws BadRequestException unless exactly one of `client_id` and `usercode` is given; NotFoundException for an unknown usercode.
   */
  async mint(req: Request, query: unknown): Promise<AttestationIssued> {
    const clientId = clientIdFromQuery(query, this.deviceCodes)
    requireEnrolled(clientId, this.clients, this.registrations)
    const iat = Math.floor(Date.now() / 1000)
    const jti = randomUUID()
    const attestation = await this.crypto.sign({
      aud: this.urls.urlFor(req, '/device/'),
      iss: clientId,
      sub: clientId,
      iat,
      exp: iat + ATTESTATION_SECONDS,
      jti,
    })
    return {
      attestation,
      jti,
      url: `${this.urls.urlFor(req, '/static/selfsetup.html')}?${attestation}`,
      expires_in: ATTESTATION_SECONDS,
    }
  }

  private pendingCode({ client_id, device_code }: Form, now: Date): DeviceCodeRecord {
    const record = this.registrations.registrableCode(client_id, device_code, now)
    if (record === undefined) throw new AttestationError(400)
    return record
  }

  private approverIdentity({ approverClientId }: AttestationClaims): string {
    if (this.clients.get(approverClientId) === undefined) throw new AttestationError(400)
    const identityId = this.registrations.identityIdOf(approverClientId)
    if (identityId === undefined || this.identities.get(identityId) === undefined) throw new AttestationError(400)
    return identityId
  }
}
