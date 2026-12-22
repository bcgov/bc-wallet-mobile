import { Controller, HttpCode, Post } from '@nestjs/common'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { NonceResponse } from '../dto/nonce-response.dto.js'
import { NonceService } from '../services/nonce.service.js'

@Controller('device/nonces')
export class NoncesController {
  constructor(private readonly nonceService: NonceService) {}

  // 200, not Nest's default 201 for POST.
  @Post(':os')
  @HttpCode(200)
  @RouteName(IasRoute.Nonces)
  create(): NonceResponse {
    return this.nonceService.create()
  }
}
