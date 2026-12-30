import { Controller, Get, Req, Res, UseFilters } from '@nestjs/common'
import type { Request, Response } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { AccountUnauthorizedFilter } from '../filters/account-unauthorized.filter.js'
import { setAccountPageHeaders } from '../page-headers.js'
import { AccountService } from '../services/account.service.js'

@Controller('account')
@UseFilters(AccountUnauthorizedFilter)
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  // The headers are set after the service, not with `@Header`: Nest applies that before the handler runs, so a
  // scenario fault would carry the page's headers.
  @Get()
  @RouteName(IasRoute.Account)
  account(@Res({ passthrough: true }) res: Response): string {
    const page = this.accountService.accountPage()
    setAccountPageHeaders(res)
    return page
  }

  @Get('embedded/devices')
  @RouteName(IasRoute.AccountDevices)
  devices(@Req() req: Request, @Res({ passthrough: true }) res: Response): string {
    const page = this.accountService.devicesPage(req)
    setAccountPageHeaders(res)
    return page
  }
}
