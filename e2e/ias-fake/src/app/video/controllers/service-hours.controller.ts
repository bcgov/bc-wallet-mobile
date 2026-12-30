import { Body, Controller, Delete, Get, Headers, HttpCode, Put, Query } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import type { ServiceHours } from '../dto/video.dto.js'
import { ServiceHoursService } from '../services/service-hours.service.js'

@Controller('__fake')
export class ServiceHoursController {
  constructor(private readonly hours: ServiceHoursService) {}

  @Get('service-hours')
  view(): ServiceHours {
    return this.hours.view()
  }

  @Put('service-hours')
  set(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders, @Body() body: unknown): ServiceHours {
    return this.hours.set(query, headers, body)
  }

  @Delete('service-hours')
  @HttpCode(204)
  restore(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders): void {
    this.hours.restore(query, headers)
  }
}
