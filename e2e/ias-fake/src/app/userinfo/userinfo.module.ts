import { Module } from '@nestjs/common'

import { BearerAuthModule } from '../bearer-auth/bearer-auth.module.js'
import { CryptoModule } from '../crypto/crypto.module.js'
import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { PictureController } from './controllers/picture.controller.js'
import { UserinfoController } from './controllers/userinfo.controller.js'
import { UserinfoService } from './services/userinfo.service.js'

@Module({
  imports: [BearerAuthModule, CryptoModule, DeviceRegistrationsModule],
  controllers: [UserinfoController, PictureController],
  providers: [UserinfoService],
  exports: [UserinfoService],
})
export class UserinfoModule {}
