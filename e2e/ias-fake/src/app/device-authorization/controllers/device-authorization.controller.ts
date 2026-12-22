import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type {
  DeviceAuthorizationResponse,
  TransferAuthorizationResponse,
} from '../dto/device-authorization-response.dto.js'
import { DeviceAuthorizationService } from '../services/device-authorization.service.js'

@Controller('device/devicecode')
export class DeviceAuthorizationController {
  constructor(private readonly deviceAuthorizationService: DeviceAuthorizationService) {}

  @Post()
  @HttpCode(200) // 200, not Nest's default 201 for POST
  @RouteName(IasRoute.DeviceAuthorization)
  authorize(
    @Req() req: Request,
    @Body() body: Record<string, unknown> | undefined
  ): DeviceAuthorizationResponse | TransferAuthorizationResponse {
    return this.deviceAuthorizationService.authorize(req, body)
  }
}
