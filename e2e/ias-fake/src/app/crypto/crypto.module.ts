import { Module } from '@nestjs/common'

import { CryptoController } from './controllers/crypto.controller.js'
import { CryptoFaultService } from './services/crypto-fault.service.js'
import { CryptoService } from './services/crypto.service.js'

@Module({
  controllers: [CryptoController],
  providers: [CryptoService, CryptoFaultService],
  exports: [CryptoService, CryptoFaultService],
})
export class CryptoModule {}
