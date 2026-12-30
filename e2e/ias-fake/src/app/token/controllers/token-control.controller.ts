import { Body, Controller, HttpCode, Put, Query } from '@nestjs/common'

import type { TokenLifetimeView } from '../dto/token-lifetime.dto.js'
import { TokenLifetimeService } from '../services/token-lifetime.service.js'

/** The control API: it carries no `RouteName`, so it is never faulted or recorded in `/__fake/requests`. */
@Controller('__fake')
export class TokenControlController {
  constructor(private readonly lifetimes: TokenLifetimeService) {}

  @Put('token-lifetime')
  @HttpCode(200)
  set(@Query() query: unknown, @Body() body: unknown): TokenLifetimeView {
    return this.lifetimes.set(query, body)
  }
}
