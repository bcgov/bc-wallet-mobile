import { Body, Controller, Get, HttpCode, Param, Post, Req, UseFilters } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { BearerTokenErrorFilter } from '../../bearer-auth/filters/bearer-token-error.filter.js'
import { AttestationRoute } from '../attestation.routes.js'
import { AttestationErrorFilter } from '../filters/attestation-error.filter.js'
import { AttestationService } from '../services/attestation.service.js'

/** Every answer is a bare status with no body: the app reads only the status. */
@Controller('device/attestations')
@UseFilters(AttestationErrorFilter, BearerTokenErrorFilter)
export class AttestationController {
  constructor(private readonly attestations: AttestationService) {}

  @Post()
  @HttpCode(201)
  @RouteName(IasRoute.Attestations)
  approve(@Body() body: unknown): void {
    this.attestations.approve(body)
  }

  // The param is not named `client_id` or `usercode`, which the client resolver reads from the path.
  @Get(':jti')
  @RouteName(AttestationRoute.Status)
  status(@Req() req: Request, @Param('jti') jti: string): void {
    this.attestations.status(req, jti)
  }
}
