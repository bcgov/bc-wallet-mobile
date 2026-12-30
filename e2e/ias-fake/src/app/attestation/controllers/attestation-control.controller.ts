import { Controller, Post, Query, Req } from '@nestjs/common'
import type { Request } from 'express'

import type { AttestationIssued } from '../dto/attestation.dto.js'
import { AttestationService } from '../services/attestation.service.js'

/** The control API: it carries no `RouteName`, so it is never faulted or recorded in `/__fake/requests`. */
@Controller('__fake')
export class AttestationControlController {
  constructor(private readonly attestations: AttestationService) {}

  @Post('attestations')
  mint(@Req() req: Request, @Query() query: unknown): Promise<AttestationIssued> {
    return this.attestations.mint(req, query)
  }
}
