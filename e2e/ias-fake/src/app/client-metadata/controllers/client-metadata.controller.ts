import { Controller, Get, Req, Res, UseFilters } from '@nestjs/common'
import type { Request, Response } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import { BearerTokenErrorFilter } from '../../bearer-auth/filters/bearer-token-error.filter.js'
import { setNoCacheHeaders } from '../../bearer-auth/no-cache.js'
import type { ClientMetadataResponse } from '../dto/client-metadata.dto.js'
import { ClientMetadataService } from '../services/client-metadata.service.js'

@Controller('device/clients/metadata')
@UseFilters(BearerTokenErrorFilter)
export class ClientMetadataController {
  constructor(private readonly clientMetadataService: ClientMetadataService) {}

  @Get()
  @RouteName(IasRoute.ClientMetadata)
  clients(@Req() req: Request, @Res({ passthrough: true }) res: Response): ClientMetadataResponse {
    const body = this.clientMetadataService.clients(req)
    setNoCacheHeaders(res)
    return body
  }
}
