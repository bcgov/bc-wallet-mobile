import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common'
import type { Request } from 'express'

import { IasRoute, RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { RegistrationResponse } from '../dto/registration.dto.js'
import { RegistrationService } from '../services/registration.service.js'

@Controller('device/register')
export class RegistrationController {
  constructor(private readonly registrationService: RegistrationService) {}

  // 201: Nest's default is kept here, unlike the 200 of the neighbouring POSTs.
  @Post()
  @RouteName(IasRoute.Register)
  register(@Req() req: Request, @Body() body: unknown): Promise<RegistrationResponse> {
    return this.registrationService.register(req, body)
  }

  @Get(':clientId')
  @RouteName(IasRoute.RegisterRead)
  read(@Req() req: Request, @Param('clientId') clientId: string): RegistrationResponse {
    return this.registrationService.read(req, clientId)
  }

  @Put(':clientId')
  @RouteName(IasRoute.RegisterUpdate)
  update(
    @Req() req: Request,
    @Param('clientId') clientId: string,
    @Body() body: unknown
  ): Promise<RegistrationResponse> {
    return this.registrationService.update(req, clientId, body)
  }

  @Delete(':clientId')
  @HttpCode(204)
  @RouteName(IasRoute.RegisterDelete)
  remove(@Req() req: Request, @Param('clientId') clientId: string): void {
    this.registrationService.remove(req, clientId)
  }
}
