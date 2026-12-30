import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common'
import type { Request } from 'express'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import type { ServiceHours, VideoCallResponse, VideoDestination, VideoSessionResponse } from '../dto/video.dto.js'
import { ServiceHoursService } from '../services/service-hours.service.js'
import { VideoService } from '../services/video.service.js'
import { VideoRoute } from '../video.routes.js'

@Controller('video/v2')
export class VideoController {
  constructor(
    private readonly video: VideoService,
    private readonly hours: ServiceHoursService
  ) {}

  @Post('sessions')
  @RouteName(VideoRoute.SessionCreate)
  createSession(@Req() req: Request, @Body() body: unknown): VideoSessionResponse {
    return this.video.createSession(req, body)
  }

  @Put('sessions/:id')
  @RouteName(VideoRoute.SessionUpdate)
  updateSession(@Param('id') id: string): void {
    this.video.sessionIdOf(id)
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @RouteName(VideoRoute.SessionDelete)
  deleteSession(@Param('id') id: string): void {
    this.video.sessionIdOf(id)
  }

  @Post('sessions/:id/calls')
  @RouteName(VideoRoute.CallCreate)
  createCall(@Param('id') id: string, @Body() body: unknown): VideoCallResponse {
    return this.video.createCall(id, body)
  }

  // The call id is unused: nothing is stored, so there is no call to find.
  @Put('sessions/:id/calls/:clientCallId')
  @RouteName(VideoRoute.CallUpdate)
  updateCall(@Param('id') id: string): void {
    this.video.sessionIdOf(id)
  }

  @Get('destinations')
  @RouteName(VideoRoute.Destinations)
  destinations(): VideoDestination[] {
    return this.video.destinations()
  }

  @Get('service_hours')
  @RouteName(VideoRoute.ServiceHours)
  serviceHours(): ServiceHours {
    return this.hours.view()
  }
}
