import { Module } from '@nestjs/common'

import { BearerAuthModule } from '../bearer-auth/bearer-auth.module.js'
import { CryptoModule } from '../crypto/crypto.module.js'
import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { AttestationControlController } from './controllers/attestation-control.controller.js'
import { AttestationController } from './controllers/attestation.controller.js'
import { AttestationErrorFilter } from './filters/attestation-error.filter.js'
import { AttestationService } from './services/attestation.service.js'

@Module({
  imports: [BearerAuthModule, CryptoModule, DeviceRegistrationsModule],
  controllers: [AttestationController, AttestationControlController],
  providers: [AttestationService, AttestationErrorFilter],
  exports: [AttestationService],
})
export class AttestationModule {}
