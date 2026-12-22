import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseFilters } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { CardtapRoute } from '../cardtap.routes.js'
import type { PairingLoginResponse } from '../dto/pairing.dto.js'
import type { StatusResponse } from '../dto/status-response.dto.js'
import type { TermsResponse } from '../dto/terms-response.dto.js'
import { CardtapErrorFilter } from '../filters/cardtap-error.filter.js'
import { CardtapService } from '../services/cardtap.service.js'
import { PairingService } from '../services/pairing.service.js'

@Controller('cardtap')
@UseFilters(CardtapErrorFilter)
export class CardtapController {
  constructor(
    private readonly cardtapService: CardtapService,
    private readonly pairing: PairingService
  ) {}

  @Get('v3/status/:os/mobile_card')
  @RouteName(IasRoute.CardtapStatus)
  status(@Req() req: Request, @Param('os') os: string): StatusResponse {
    return this.cardtapService.status(req, os)
  }

  @Get('v3/terms')
  @RouteName(IasRoute.CardtapTerms)
  terms(): TermsResponse {
    return this.cardtapService.terms()
  }

  @Post('v3/mobile/assertion')
  @HttpCode(200)
  @RouteName(IasRoute.LoginAssertion)
  login(@Req() req: Request, @Body() body: unknown): PairingLoginResponse {
    return this.pairing.login(req, body)
  }

  @Delete('v3/devices/:id/pairings')
  @RouteName(CardtapRoute.PairingsDelete)
  forgetPairings(@Req() req: Request): void {
    this.pairing.forget(req)
  }
}
