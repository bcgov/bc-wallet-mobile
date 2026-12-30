import { Module } from '@nestjs/common'

import { BearerAuthModule } from '../bearer-auth/bearer-auth.module.js'
import { clientList } from '../client-metadata/services/client-list.js'
import { AppVersionsController } from './controllers/app-versions.controller.js'
import { CardtapController } from './controllers/cardtap.controller.js'
import { PairingCodesController } from './controllers/pairing-codes.controller.js'
import { ServiceNoticeController } from './controllers/service-notice.controller.js'
import { CardtapErrorFilter } from './filters/cardtap-error.filter.js'
import { AppVersionsService } from './services/app-versions.service.js'
import { CardtapService } from './services/cardtap.service.js'
import { PAIRING_CLIENTS, PairingService } from './services/pairing.service.js'
import { ServiceNoticeService } from './services/service-notice.service.js'

@Module({
  imports: [BearerAuthModule],
  controllers: [CardtapController, PairingCodesController, AppVersionsController, ServiceNoticeController],
  providers: [
    AppVersionsService,
    CardtapService,
    PairingService,
    ServiceNoticeService,
    CardtapErrorFilter,
    { provide: PAIRING_CLIENTS, useValue: clientList },
  ],
  exports: [CardtapService],
})
export class CardtapModule {}
