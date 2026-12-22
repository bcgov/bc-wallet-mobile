import { Controller, Post, Query, Req } from '@nestjs/common'
import type { Request } from 'express'

import type { PairingCodeIssued } from '../dto/pairing.dto.js'
import { PairingService } from '../services/pairing.service.js'

/** The control API: it carries no `RouteName`, so it is never faulted or recorded in `/__fake/requests`. */
@Controller('__fake')
export class PairingCodesController {
  constructor(private readonly pairing: PairingService) {}

  @Post('pairing-codes')
  issue(@Req() req: Request, @Query() query: unknown): PairingCodeIssued {
    return this.pairing.issue(req, query)
  }
}
