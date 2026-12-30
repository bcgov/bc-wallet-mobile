import { Controller, Get } from '@nestjs/common'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { EvidenceMetadataResponse } from '../dto/evidence-metadata.dto.js'
import { EvidenceRoute } from '../evidence.routes.js'
import { EvidenceMetadataService } from '../services/evidence-metadata.service.js'

@Controller('evidence')
export class MetadataController {
  constructor(private readonly metadata: EvidenceMetadataService) {}

  @Get('metadata')
  @RouteName(EvidenceRoute.Metadata)
  get(): EvidenceMetadataResponse {
    return this.metadata.metadata()
  }
}
