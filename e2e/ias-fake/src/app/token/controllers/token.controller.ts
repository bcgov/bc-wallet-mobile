import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { TokenResponse } from '../dto/token-response.dto.js'
import { TokenService } from '../services/token.service.js'

@Controller('device/token')
export class TokenController {
  constructor(private readonly tokenService: TokenService) {}

  @Post()
  @HttpCode(200) // 200, not Nest's default 201 for POST
  @RouteName(IasRoute.Token)
  token(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: Record<string, unknown> | undefined
  ): Promise<TokenResponse> {
    // Set before the service runs so its error responses carry them too.
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Pragma', 'no-cache')
    return this.tokenService.exchange(req, body)
  }
}
