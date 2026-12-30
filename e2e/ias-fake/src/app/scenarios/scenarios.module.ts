import { Module } from '@nestjs/common'
import { APP_FILTER, APP_INTERCEPTOR, DiscoveryModule as NestDiscoveryModule } from '@nestjs/core'

import { CryptoModule } from '../crypto/crypto.module.js'
import { DeviceRegistrationsModule } from '../device-registrations/device-registrations.module.js'
import { ControlPanelController } from './controllers/control-panel.controller.js'
import { ScenariosController } from './controllers/scenarios.controller.js'
import { ScenarioFaultFilter } from './filters/scenario-fault.filter.js'
import { ScenarioInterceptor } from './interceptors/scenario.interceptor.js'
import { RequestLogRepository } from './repositories/request-log.repository.js'
import { ScenarioRepository } from './repositories/scenario.repository.js'
import { ClientResolverService } from './services/client-resolver.service.js'
import { ControlPageAssetsService } from './services/control-page-assets.service.js'
import { ControlPanelService } from './services/control-panel.service.js'
import { RouteCatalogService } from './services/route-catalog.service.js'
import { ScenariosService } from './services/scenarios.service.js'
import { DEFAULT_MAX_HOLD_MS, MAX_HOLD_MS, TransportFaultService } from './services/transport-fault.service.js'

@Module({
  imports: [NestDiscoveryModule, CryptoModule, DeviceRegistrationsModule],
  controllers: [ScenariosController, ControlPanelController],
  providers: [
    ScenarioRepository,
    RequestLogRepository,
    ClientResolverService,
    RouteCatalogService,
    ScenariosService,
    ControlPanelService,
    ControlPageAssetsService,
    TransportFaultService,
    { provide: MAX_HOLD_MS, useValue: DEFAULT_MAX_HOLD_MS },
    { provide: APP_INTERCEPTOR, useClass: ScenarioInterceptor },
    { provide: APP_FILTER, useClass: ScenarioFaultFilter },
  ],
  exports: [ScenariosService],
})
export class ScenariosModule {}
