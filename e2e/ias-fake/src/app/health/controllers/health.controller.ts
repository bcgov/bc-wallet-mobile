import { Controller, Get } from '@nestjs/common'

import { HealthService } from '../services/health.service.js'

@Controller('__fake')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('health')
  health() {
    return { status: 'ok' }
  }

  @Get('version')
  version() {
    return this.healthService.version()
  }
}
