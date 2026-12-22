import { Body, Controller, Delete, Get, Headers, HttpCode, Post, Put, Query } from '@nestjs/common'

import type { IncomingHttpHeaders } from 'node:http'

import { ScenariosService } from '../services/scenarios.service.js'

// No RouteName: the control API is never faulted or logged. No auth, by design: test-only and in-memory.
@Controller('__fake')
export class ScenariosController {
  constructor(private readonly scenariosService: ScenariosService) {}

  @Put('scenarios')
  set(@Query() query: unknown, @Body() body: unknown) {
    return this.scenariosService.set(query, body)
  }

  @Get('scenarios')
  list(@Query() query: unknown) {
    return this.scenariosService.list(query)
  }

  @Delete('scenarios')
  @HttpCode(204)
  clear(@Query() query: unknown) {
    this.scenariosService.clear(query)
  }

  @Post('reset')
  @HttpCode(204)
  reset(@Query() query: unknown, @Headers() headers: IncomingHttpHeaders) {
    this.scenariosService.reset(query, headers)
  }

  @Get('requests')
  requests(@Query() query: unknown) {
    return this.scenariosService.requests(query)
  }
}
