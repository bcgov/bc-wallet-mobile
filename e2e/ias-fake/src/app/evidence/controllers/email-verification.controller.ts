import { Body, Controller, Headers, Param, Post, Put, UseFilters } from '@nestjs/common'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { EmailVerificationResponse } from '../dto/email-verification.dto.js'
import { EvidenceRoute } from '../evidence.routes.js'
import { EvidenceErrorFilter } from '../filters/evidence-error.filter.js'
import { EmailVerificationService } from '../services/email-verification.service.js'

@Controller('evidence/v1/emails')
@UseFilters(EvidenceErrorFilter)
export class EmailVerificationController {
  constructor(private readonly emailVerification: EmailVerificationService) {}

  @Post()
  @RouteName(EvidenceRoute.EmailCreate)
  create(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown
  ): EmailVerificationResponse {
    return this.emailVerification.create(authorization, body)
  }

  @Put(':id')
  @RouteName(EvidenceRoute.EmailConfirm)
  confirm(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown
  ): void {
    this.emailVerification.confirm(authorization, id, body)
  }
}
