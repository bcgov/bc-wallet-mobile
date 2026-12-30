import { Controller, Get, Req, Res, StreamableFile, UseFilters } from '@nestjs/common'
import type { Request, Response } from 'express'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import { BearerTokenErrorFilter } from '../../bearer-auth/filters/bearer-token-error.filter.js'
import { setNoCacheHeaders } from '../../bearer-auth/no-cache.js'
import { UserinfoService } from '../services/userinfo.service.js'
import { UserinfoRoute } from '../userinfo.routes.js'

@Controller('device/picture')
@UseFilters(BearerTokenErrorFilter)
export class PictureController {
  constructor(private readonly userinfoService: UserinfoService) {}

  @Get()
  @RouteName(UserinfoRoute.Picture)
  picture(@Req() req: Request, @Res({ passthrough: true }) res: Response): StreamableFile {
    const bytes = this.userinfoService.picture(req)
    // After the token check, so a 401 keeps the filter's own cache headers.
    setNoCacheHeaders(res)
    // A StreamableFile, not the Buffer: the Express adapter would send a Buffer through res.json.
    return new StreamableFile(bytes, { type: 'image/jpeg', length: bytes.length })
  }
}
