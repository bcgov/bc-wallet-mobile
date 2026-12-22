import { Body, Controller, Delete, Get, Headers, HttpCode, Put, Query } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import type { ServiceNoticeView } from '../dto/service-notice.dto.js'
import { ServiceNoticeService } from '../services/service-notice.service.js'

@Controller('__fake')
export class ServiceNoticeController {
  constructor(private readonly notices: ServiceNoticeService) {}

  @Get('service-notice')
  view(): ServiceNoticeView {
    return this.notices.view()
  }

  @Put('service-notice')
  publish(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders, @Body() body: unknown): ServiceNoticeView {
    return this.notices.publish(query, headers, body)
  }

  @Delete('service-notice')
  @HttpCode(204)
  clear(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders): void {
    this.notices.clear(query, headers)
  }
}
