import { Module } from '@nestjs/common'

import { CryptoModule } from '../crypto/crypto.module.js'
import { ScenariosModule } from '../scenarios/scenarios.module.js'
import { NoncesController } from './controllers/nonces.controller.js'
import { RegistrationController } from './controllers/registration.controller.js'
import { NonceService } from './services/nonce.service.js'
import { RegistrationService } from './services/registration.service.js'

@Module({
  imports: [CryptoModule, ScenariosModule],
  controllers: [RegistrationController, NoncesController],
  providers: [RegistrationService, NonceService],
  exports: [RegistrationService],
})
export class RegistrationModule {}
