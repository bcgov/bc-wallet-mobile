import { Module } from '@nestjs/common'
import { APP_FILTER } from '@nestjs/core'

import { AccountModule } from './app/account/account.module.js'
import { AttestationModule } from './app/attestation/attestation.module.js'
import { BearerAuthModule } from './app/bearer-auth/bearer-auth.module.js'
import { CardtapModule } from './app/cardtap/cardtap.module.js'
import { ClientMetadataModule } from './app/client-metadata/client-metadata.module.js'
import { CryptoModule } from './app/crypto/crypto.module.js'
import { DeviceAuthorizationModule } from './app/device-authorization/device-authorization.module.js'
import { DeviceRegistrationsModule } from './app/device-registrations/device-registrations.module.js'
import { DiscoveryModule } from './app/discovery/discovery.module.js'
import { EvidenceModule } from './app/evidence/evidence.module.js'
import { HealthModule } from './app/health/health.module.js'
import { RegistrationModule } from './app/registration/registration.module.js'
import { ScenariosModule } from './app/scenarios/scenarios.module.js'
import { TestApiModule } from './app/test-api/test-api.module.js'
import { TokenModule } from './app/token/token.module.js'
import { UserinfoModule } from './app/userinfo/userinfo.module.js'
import { VideoModule } from './app/video/video.module.js'
import { UnimplementedRouteFilter } from './common/filters/unimplemented-route.filter.js'
import { StoreModule } from './common/store/store.module.js'
import { AppConfigModule } from './config/app-config.module.js'

@Module({
  imports: [
    AppConfigModule,
    StoreModule,
    HealthModule,
    DiscoveryModule,
    CryptoModule,
    RegistrationModule,
    BearerAuthModule,
    DeviceRegistrationsModule,
    DeviceAuthorizationModule,
    TokenModule,
    UserinfoModule,
    ClientMetadataModule,
    AccountModule,
    AttestationModule,
    CardtapModule,
    EvidenceModule,
    VideoModule,
    ScenariosModule,
    TestApiModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: UnimplementedRouteFilter }],
})
export class AppModule {}
