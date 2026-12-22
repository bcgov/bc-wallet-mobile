import { Module } from '@nestjs/common'

import { CryptoModule } from '../crypto/crypto.module.js'
import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { DeviceLimitController } from './controllers/device-limit.controller.js'
import { TokenControlController } from './controllers/token-control.controller.js'
import { TokenController } from './controllers/token.controller.js'
import { DeviceLimitService } from './services/device-limit.service.js'
import { TokenLifetimeService } from './services/token-lifetime.service.js'
import { TokenService } from './services/token.service.js'

@Module({
  imports: [CryptoModule, DeviceRegistrationsModule],
  controllers: [TokenController, TokenControlController, DeviceLimitController],
  providers: [TokenService, TokenLifetimeService, DeviceLimitService],
  exports: [TokenService],
})
export class TokenModule {}
