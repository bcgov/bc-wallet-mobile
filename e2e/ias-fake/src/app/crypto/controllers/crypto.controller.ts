import { Controller, Get } from '@nestjs/common'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { Jwks } from '../dto/jwks.dto.js'
import { CryptoService } from '../services/crypto.service.js'

@Controller('device/jwk')
export class CryptoController {
  constructor(private readonly cryptoService: CryptoService) {}

  @Get()
  @RouteName(IasRoute.Jwks)
  jwks(): Jwks {
    return this.cryptoService.jwks()
  }
}
