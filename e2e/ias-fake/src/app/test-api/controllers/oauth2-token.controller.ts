import { Body, Controller, HttpCode, Post } from '@nestjs/common'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { OAuth2TokenResponse } from '../dto/test-api.dto.js'
import { TestApiService } from '../services/test-api.service.js'
import { TestApiRoute } from '../test-api.routes.js'

/** The client-credentials endpoint the test API client authenticates against; it grants anyone a dummy token. */
@Controller('oauth2/token')
export class OAuth2TokenController {
  constructor(private readonly testApiService: TestApiService) {}

  @Post()
  @HttpCode(200)
  @RouteName(TestApiRoute.Token)
  issueToken(@Body() body: unknown): OAuth2TokenResponse {
    return this.testApiService.issueToken(body)
  }
}
