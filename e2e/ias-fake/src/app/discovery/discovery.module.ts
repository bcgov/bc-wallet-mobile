import { Module } from '@nestjs/common'

import { DiscoveryController } from './controllers/discovery.controller.js'
import { DiscoveryService } from './services/discovery.service.js'

@Module({
  controllers: [DiscoveryController],
  providers: [DiscoveryService],
  exports: [DiscoveryService],
})
export class DiscoveryModule {}
