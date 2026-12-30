import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type {
  AddressUpdateResponse,
  CardRenewalResponse,
  CreateCardIdentityResponse,
  SetMobileAppExpiryResponse,
  VerifyResponse,
} from '../dto/test-api.dto.js'
import { CardService } from '../services/card.service.js'
import { MobileAppService } from '../services/mobile-app.service.js'
import { TestApiService } from '../services/test-api.service.js'
import { TestApiRoute } from '../test-api.routes.js'

/** Fake of IAS's BCSC Mobile E2E Test API. Takes no authentication: an Authorization header is ignored. */
@Controller('test/idv/v1')
export class TestApiController {
  constructor(
    private readonly testApiService: TestApiService,
    private readonly mobileApp: MobileAppService,
    private readonly card: CardService
  ) {}

  @Post('accounts')
  @HttpCode(200)
  @RouteName(TestApiRoute.CreateAccount)
  createAccount(@Body() body: unknown): CreateCardIdentityResponse {
    return this.testApiService.createAccount(body)
  }

  @Post('verifications/:usercode/decision')
  @HttpCode(200)
  @RouteName(TestApiRoute.Decision)
  decide(@Param('usercode') usercode: string, @Body() body: unknown): VerifyResponse {
    return this.testApiService.decide(usercode, body)
  }

  @Post('registrations/:usercode/email-verification/complete')
  @HttpCode(204)
  @RouteName(TestApiRoute.EmailComplete)
  completeEmailVerification(@Param('usercode') usercode: string, @Body() body: unknown): void {
    this.testApiService.completeEmailVerification(usercode, body)
  }

  @Post('accounts/mobile-app/:usercode/status')
  @HttpCode(200)
  @RouteName(TestApiRoute.MobileAppStatus)
  toggleMobileAppStatus(@Param('usercode') usercode: string, @Body() body: unknown): void {
    this.mobileApp.toggleStatus(usercode, body)
  }

  @Post('accounts/mobile-app/:usercode/expiry')
  @HttpCode(200)
  @RouteName(TestApiRoute.MobileAppExpiry)
  setMobileAppExpiry(@Param('usercode') usercode: string, @Body() body: unknown): SetMobileAppExpiryResponse {
    return this.mobileApp.setExpiry(usercode, body)
  }

  @Post('accounts/:usercode/card-status')
  @HttpCode(200)
  @RouteName(TestApiRoute.CardStatus)
  changeCardStatus(@Param('usercode') usercode: string, @Body() body: unknown): void {
    this.card.changeStatus(usercode, body)
  }

  @Post('accounts/:usercode/card-renewal')
  @HttpCode(200)
  @RouteName(TestApiRoute.CardRenewal)
  renewCard(@Param('usercode') usercode: string, @Body() body: unknown): CardRenewalResponse {
    return this.card.renew(usercode, body)
  }

  @Post('accounts/:csn/address-update')
  @HttpCode(200)
  @RouteName(TestApiRoute.AddressUpdate)
  updateAddress(@Param('csn') csn: string, @Body() body: unknown): AddressUpdateResponse {
    return this.card.updateAddress(csn, body)
  }
}
