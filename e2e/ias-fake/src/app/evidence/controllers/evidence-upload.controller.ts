import { Body, Controller, Headers, HttpCode, Param, Post, Put, Req, UseFilters } from '@nestjs/common'
import type { Request } from 'express'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { UploadResponse } from '../dto/evidence-upload.dto.js'
import { EvidenceRoute } from '../evidence.routes.js'
import { EvidenceErrorFilter } from '../filters/evidence-error.filter.js'
import { EvidenceUploadService } from '../services/evidence-upload.service.js'

@Controller('evidence/v1')
@UseFilters(EvidenceErrorFilter)
export class EvidenceUploadController {
  constructor(private readonly uploads: EvidenceUploadService) {}

  @Post('photos')
  @RouteName(EvidenceRoute.PhotoCreate)
  photo(
    @Req() req: Request,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown
  ): UploadResponse {
    return this.uploads.photo(req, authorization, body)
  }

  @Post('videos')
  @RouteName(EvidenceRoute.VideoCreate)
  video(
    @Req() req: Request,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown
  ): UploadResponse {
    return this.uploads.video(req, authorization, body)
  }

  @Post('documents')
  @RouteName(EvidenceRoute.DocumentCreate)
  documents(
    @Req() req: Request,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown
  ): UploadResponse[] {
    return this.uploads.documents(req, authorization, body)
  }

  @Put('uploads/:ref')
  @HttpCode(200)
  @RouteName(EvidenceRoute.Upload)
  upload(
    @Req() req: Request,
    @Headers('authorization') authorization: string | undefined,
    @Param('ref') ref: string
  ): Promise<void> {
    return this.uploads.receive(authorization, ref, req.headers['content-type'], req)
  }
}
