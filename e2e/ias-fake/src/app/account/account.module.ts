import { Module } from '@nestjs/common'

import { BearerAuthModule } from '../bearer-auth/bearer-auth.module.js'
import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { AccountController } from './controllers/account.controller.js'
import { AccountService } from './services/account.service.js'

@Module({
  imports: [BearerAuthModule, DeviceRegistrationsModule],
  controllers: [AccountController],
  providers: [AccountService],
  exports: [AccountService],
})
export class AccountModule {}
