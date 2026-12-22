import { Body, Controller, Delete, Get, Headers, HttpCode, Put, Query } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import type { AppVersionsView } from '../dto/app-versions.dto.js'
import { AppVersionsService } from '../services/app-versions.service.js'

@Controller('__fake')
export class AppVersionsController {
  constructor(private readonly versions: AppVersionsService) {}

  @Get('app-versions')
  view(): AppVersionsView {
    return this.versions.view()
  }

  @Put('app-versions')
  set(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders, @Body() body: unknown): AppVersionsView {
    return this.versions.set(query, headers, body)
  }

  @Delete('app-versions')
  @HttpCode(204)
  clear(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders): void {
    this.versions.clear(query, headers)
  }
}
