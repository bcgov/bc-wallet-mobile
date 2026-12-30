import { Controller, Get, Req, Res, UseFilters } from '@nestjs/common'
import type { Request, Response } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { BearerTokenErrorFilter } from '../../bearer-auth/filters/bearer-token-error.filter.js'
import { setNoCacheHeaders } from '../../bearer-auth/no-cache.js'
import { UserinfoService } from '../services/userinfo.service.js'

@Controller('device/userinfo')
@UseFilters(BearerTokenErrorFilter)
export class UserinfoController {
  constructor(private readonly userinfoService: UserinfoService) {}

  @Get()
  @RouteName(IasRoute.Userinfo)
  async userinfo(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<string> {
    const jwe = await this.userinfoService.userinfo(req)
    // Not `@Header`: Nest applies it before the handler, so the 401 and 500 JSON bodies would carry it.
    res.type('application/jwt')
    setNoCacheHeaders(res)
    return jwe
  }
}
