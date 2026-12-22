import { Controller, Get, Req } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { DiscoveryService } from '../services/discovery.service.js'

@Controller('device/.well-known')
export class DiscoveryController {
  constructor(private readonly discoveryService: DiscoveryService) {}

  @Get('openid-configuration')
  @RouteName(IasRoute.Discovery)
  openidConfiguration(@Req() req: Request) {
    return this.discoveryService.openidConfiguration(req)
  }
}
