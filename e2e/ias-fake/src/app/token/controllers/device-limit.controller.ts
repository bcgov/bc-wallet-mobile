import { Body, Controller, Delete, Get, Headers, HttpCode, Put, Query } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import type { DeviceLimitView } from '../dto/device-limit.dto.js'
import { DeviceLimitService } from '../services/device-limit.service.js'

@Controller('__fake')
export class DeviceLimitController {
  constructor(private readonly deviceLimit: DeviceLimitService) {}

  @Get('device-limit')
  view(): DeviceLimitView {
    return this.deviceLimit.view()
  }

  @Put('device-limit')
  set(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders, @Body() body: unknown): DeviceLimitView {
    return this.deviceLimit.set(query, headers, body)
  }

  @Delete('device-limit')
  @HttpCode(204)
  restore(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders): void {
    this.deviceLimit.restore(query, headers)
  }
}
