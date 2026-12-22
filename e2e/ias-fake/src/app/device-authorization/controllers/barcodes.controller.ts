import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { DeviceAuthorizationResponse } from '../dto/device-authorization-response.dto.js'
import { DeviceAuthorizationService } from '../services/device-authorization.service.js'

@Controller('device/barcodes')
export class BarcodesController {
  constructor(private readonly deviceAuthorizationService: DeviceAuthorizationService) {}

  @Post(':client_id')
  @HttpCode(200) // 200, not Nest's default 201 for POST
  @RouteName(IasRoute.Barcodes)
  match(@Req() req: Request, @Param('client_id') clientId: string, @Body() body: unknown): DeviceAuthorizationResponse {
    return this.deviceAuthorizationService.authorizeBarcodes(req, clientId, body)
  }
}
