import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, UseFilters } from '@nestjs/common'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { VerificationResponse, VerificationStatusResponse } from '../dto/verification.dto.js'
import { EvidenceRoute } from '../evidence.routes.js'
import { EvidenceErrorFilter } from '../filters/evidence-error.filter.js'
import { VerificationService } from '../services/verification.service.js'

@Controller('evidence/v1/verifications')
@UseFilters(EvidenceErrorFilter)
export class VerificationController {
  constructor(private readonly verifications: VerificationService) {}

  @Post()
  @RouteName(EvidenceRoute.VerificationCreate)
  create(@Headers('authorization') authorization: string | undefined): VerificationResponse {
    return this.verifications.create(authorization)
  }

  @Get(':id/prompts')
  @RouteName(EvidenceRoute.VerificationPrompts)
  prompts(@Headers('authorization') authorization: string | undefined, @Param('id') id: string): VerificationResponse {
    return this.verifications.prompts(authorization, id)
  }

  @Put(':id')
  @HttpCode(200)
  @RouteName(EvidenceRoute.VerificationSubmit)
  submit(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown
  ): VerificationStatusResponse {
    return this.verifications.submit(authorization, id, body)
  }

  @Get(':id')
  @RouteName(EvidenceRoute.VerificationStatus)
  status(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string
  ): VerificationStatusResponse {
    return this.verifications.status(authorization, id)
  }

  @Delete(':id')
  @HttpCode(204)
  @RouteName(EvidenceRoute.VerificationCancel)
  cancel(@Headers('authorization') authorization: string | undefined, @Param('id') id: string): void {
    this.verifications.cancel(authorization, id)
  }
}
