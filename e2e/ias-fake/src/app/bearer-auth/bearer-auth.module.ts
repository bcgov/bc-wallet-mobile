import { Module } from '@nestjs/common'

import { BearerAuthService } from './services/bearer-auth.service.js'

@Module({
  providers: [BearerAuthService],
  exports: [BearerAuthService],
})
export class BearerAuthModule {}
