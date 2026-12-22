import { Module } from '@nestjs/common'

import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { BarcodesController } from './controllers/barcodes.controller.js'
import { DeviceAuthorizationController } from './controllers/device-authorization.controller.js'
import { DeviceAuthorizationService } from './services/device-authorization.service.js'

@Module({
  imports: [DeviceRegistrationsModule],
  controllers: [DeviceAuthorizationController, BarcodesController],
  providers: [DeviceAuthorizationService],
  exports: [DeviceAuthorizationService],
})
export class DeviceAuthorizationModule {}
