import { Module } from '@nestjs/common'

import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { EmailVerificationController } from './controllers/email-verification.controller.js'
import { EvidenceUploadController } from './controllers/evidence-upload.controller.js'
import { MetadataController } from './controllers/metadata.controller.js'
import { VerificationController } from './controllers/verification.controller.js'
import { EmailVerificationService } from './services/email-verification.service.js'
import { EvidenceMetadataService } from './services/evidence-metadata.service.js'
import { EvidenceUploadService } from './services/evidence-upload.service.js'
import { VerificationService } from './services/verification.service.js'

@Module({
  imports: [DeviceRegistrationsModule],
  controllers: [EmailVerificationController, MetadataController, VerificationController, EvidenceUploadController],
  providers: [EmailVerificationService, EvidenceMetadataService, VerificationService, EvidenceUploadService],
  exports: [EmailVerificationService, VerificationService],
})
export class EvidenceModule {}
