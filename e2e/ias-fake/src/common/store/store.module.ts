import { Global, Module } from '@nestjs/common'

import { AppVersionStore, InMemoryAppVersionStore } from './app-version.store.js'
import { AttestationStore, InMemoryAttestationStore } from './attestation.store.js'
import { ClientStore, InMemoryClientStore } from './client.store.js'
import { DeviceCodeStore, InMemoryDeviceCodeStore } from './device-code.store.js'
import { DeviceLimitStore, InMemoryDeviceLimitStore } from './device-limit.store.js'
import { IdentityStore, InMemoryIdentityStore } from './identity.store.js'
import { InMemoryPairingCodeStore, PairingCodeStore } from './pairing-code.store.js'
import type { Resettable } from './resettable.js'
import { InMemoryServiceHoursStore, ServiceHoursStore } from './service-hours.store.js'
import { InMemoryServiceNoticeStore, ServiceNoticeStore } from './service-notice.store.js'
import { StoreResetService } from './store-reset.service.js'
import { InMemoryTokenStore, TokenStore } from './token.store.js'

@Global()
@Module({
  providers: [
    { provide: AppVersionStore, useClass: InMemoryAppVersionStore },
    { provide: AttestationStore, useClass: InMemoryAttestationStore },
    { provide: ClientStore, useClass: InMemoryClientStore },
    { provide: DeviceCodeStore, useClass: InMemoryDeviceCodeStore },
    { provide: DeviceLimitStore, useClass: InMemoryDeviceLimitStore },
    { provide: IdentityStore, useClass: InMemoryIdentityStore },
    { provide: PairingCodeStore, useClass: InMemoryPairingCodeStore },
    { provide: ServiceHoursStore, useClass: InMemoryServiceHoursStore },
    { provide: ServiceNoticeStore, useClass: InMemoryServiceNoticeStore },
    { provide: TokenStore, useClass: InMemoryTokenStore },
    {
      provide: StoreResetService,
      useFactory: (...stores: Resettable[]) => new StoreResetService(stores),
      inject: [
        AppVersionStore,
        AttestationStore,
        ClientStore,
        DeviceCodeStore,
        DeviceLimitStore,
        IdentityStore,
        PairingCodeStore,
        ServiceHoursStore,
        ServiceNoticeStore,
        TokenStore,
      ],
    },
  ],
  exports: [
    AppVersionStore,
    AttestationStore,
    ClientStore,
    DeviceCodeStore,
    DeviceLimitStore,
    IdentityStore,
    PairingCodeStore,
    ServiceHoursStore,
    ServiceNoticeStore,
    TokenStore,
    StoreResetService,
  ],
})
export class StoreModule {}
