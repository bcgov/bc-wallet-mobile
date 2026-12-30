import { Module } from '@nestjs/common'

import { ServiceHoursController } from './controllers/service-hours.controller.js'
import { VideoController } from './controllers/video.controller.js'
import { ServiceHoursService } from './services/service-hours.service.js'
import { VideoService } from './services/video.service.js'

@Module({
  controllers: [VideoController, ServiceHoursController],
  providers: [VideoService, ServiceHoursService],
  exports: [VideoService],
})
export class VideoModule {}
