import { Module } from '@nestjs/common'

import { DeviceRegistrationsService } from './services/device-registrations.service.js'

@Module({
  providers: [DeviceRegistrationsService],
  exports: [DeviceRegistrationsService],
})
export class DeviceRegistrationsModule {}
