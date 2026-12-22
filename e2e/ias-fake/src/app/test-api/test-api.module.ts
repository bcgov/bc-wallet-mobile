import { Module } from '@nestjs/common'
import { APP_FILTER } from '@nestjs/core'

import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { EvidenceModule } from '../evidence/evidence.module.js'
import { OAuth2TokenController } from './controllers/oauth2-token.controller.js'
import { TestApiController } from './controllers/test-api.controller.js'
import { EmptyBodyFilter } from './filters/empty-body.filter.js'
import { CardService } from './services/card.service.js'
import { MobileAppService } from './services/mobile-app.service.js'
import { TestApiService } from './services/test-api.service.js'

@Module({
  imports: [EvidenceModule, DeviceRegistrationsModule],
  controllers: [TestApiController, OAuth2TokenController],
  providers: [TestApiService, MobileAppService, CardService, { provide: APP_FILTER, useClass: EmptyBodyFilter }],
  exports: [TestApiService],
})
export class TestApiModule {}
