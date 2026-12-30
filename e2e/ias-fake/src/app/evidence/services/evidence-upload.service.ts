import { createHash, randomUUID } from 'node:crypto'

import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { DeviceCodeRecord, DeviceCodeStore, EvidenceUploadRecord } from '../../../common/store/device-code.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import type { DeclaredUpload, UploadResponse } from '../dto/evidence-upload.dto.js'
import { conflict, resourceNotFound } from '../errors/evidence.error.js'
import { documentDeclarations, photoDeclaration, videoDeclaration } from './evidence-upload.validation.js'
import { authenticate } from './pre-verification-auth.js'

const UPLOAD_PATH = '/evidence/v1/uploads/'

@Injectable()
export class EvidenceUploadService {
  constructor(
    private readonly deviceCodes: DeviceCodeStore,
    private readonly publicUrls: PublicUrlService,
    private readonly registrations: DeviceRegistrationsService
  ) {}

  photo(req: Request, authorization: string | undefined, body: unknown): UploadResponse {
    return this.declare(req, authorization, 'photo', () => [photoDeclaration(body)])[0]
  }

  video(req: Request, authorization: string | undefined, body: unknown): UploadResponse {
    return this.declare(req, authorization, 'video', () => [videoDeclaration(body)])[0]
  }

  documents(req: Request, authorization: string | undefined, body: unknown): UploadResponse[] {
    return this.declare(req, authorization, 'document', () => documentDeclarations(body))
  }

  /**
   * Measures the bytes and discards them. Eligibility is checked before the body is read, so a known refusal
   * is not held for the transfer, and again on a fresh read before saving, so a reset, a registration
   * deletion, an approval or a concurrent upload during the transfer is honoured.
   * @throws EvidenceError 401, 409, 404 for a reference this registration does not hold.
   */
  async receive(
    authorization: string | undefined,
    ref: string,
    contentType: string | undefined,
    body: AsyncIterable<Buffer>
  ): Promise<void> {
    this.eligible(authorization, ref)

    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of body) {
      hash.update(chunk)
      size += chunk.length
    }

    const record = this.eligible(authorization, ref)
    const received = { sha256: hash.digest('hex'), size, ...(contentType === undefined ? {} : { contentType }) }
    const evidenceUploads = (record.evidenceUploads ?? []).map((upload) =>
      upload.ref === ref ? { ...upload, received } : upload
    )
    this.deviceCodes.save({ ...record, evidenceUploads })
  }

  /** Authenticates, refuses a closed registration, then validates, so state is checked before the body. */
  private declare(
    req: Request,
    authorization: string | undefined,
    kind: EvidenceUploadRecord['kind'],
    validate: () => DeclaredUpload[]
  ): UploadResponse[] {
    const record = authenticate(this.deviceCodes, authorization)
    this.refuseRegistered(record)

    const added = validate().map(({ label, declared }) => ({
      ref: randomUUID(),
      kind,
      ...(label === undefined ? {} : { label }),
      declared,
    }))
    this.deviceCodes.save({ ...record, evidenceUploads: [...(record.evidenceUploads ?? []), ...added] })
    return added.map(({ ref, label }) => ({
      ...(label === undefined ? {} : { label }),
      upload_uri: this.publicUrls.urlFor(req, `${UPLOAD_PATH}${ref}`),
    }))
  }

  private eligible(authorization: string | undefined, ref: string): DeviceCodeRecord {
    const record = authenticate(this.deviceCodes, authorization)
    this.refuseRegistered(record)
    if (!record.evidenceUploads?.some((upload) => upload.ref === ref)) throw resourceNotFound()
    return record
  }

  private refuseRegistered(record: DeviceCodeRecord): void {
    if (this.registrations.isRegistered(record)) throw conflict()
  }
}
