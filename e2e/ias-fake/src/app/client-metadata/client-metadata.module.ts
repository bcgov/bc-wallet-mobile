import { Module } from '@nestjs/common'

import { BearerAuthModule } from '../bearer-auth/bearer-auth.module.js'
import { ClientMetadataController } from './controllers/client-metadata.controller.js'
import { ClientMetadataService } from './services/client-metadata.service.js'

@Module({
  imports: [BearerAuthModule],
  controllers: [ClientMetadataController],
  providers: [ClientMetadataService],
  exports: [ClientMetadataService],
})
export class ClientMetadataModule {}
