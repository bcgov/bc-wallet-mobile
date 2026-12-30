import { Global, Module } from '@nestjs/common'

import { PublicUrlService } from '../common/public-url/public-url.service.js'
import { AppConfig } from './app-config.js'

@Global()
@Module({
  providers: [{ provide: AppConfig, useFactory: () => AppConfig.fromEnv() }, PublicUrlService],
  exports: [AppConfig, PublicUrlService],
})
export class AppConfigModule {}
