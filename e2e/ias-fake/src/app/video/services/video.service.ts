import { HttpException, Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import type { VideoCallResponse, VideoDestination, VideoSessionResponse } from '../dto/video.dto.js'

// Ordered by priority descending.
const DESTINATIONS: VideoDestination[] = [
  { destination_name: 'Default Priority Queue Destination', destination_priority: 3 },
  { destination_name: 'Test Harness Queue Destination', destination_priority: 2 },
]

const badRequest = (message: string) => new HttpException({ message }, 400)

const requiredField = (body: unknown, name: string): string => {
  const value =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)[name]
      : undefined
  if (typeof value !== 'string' || value.trim() === '') throw badRequest(`${name} is null or empty`)
  return value
}

const epochSeconds = (now: Date) => Math.floor(now.getTime() / 1000)

@Injectable()
export class VideoService {
  // Monotonic and never reset, so an id is never reissued.
  private nextSessionId = 1
  private nextCallId = 1

  constructor(private readonly publicUrls: PublicUrlService) {}

  createSession(req: Request, body: unknown, now = new Date()): VideoSessionResponse {
    const clientId = requiredField(body, 'client_id')
    const deviceCode = requiredField(body, 'device_code')
    const sessionId = this.nextSessionId++
    const room = `ias-fake-room-${sessionId}`
    const date = epochSeconds(now)
    return {
      client_id: clientId,
      device_code: deviceCode,
      session_id: sessionId,
      destination_host: new URL(this.publicUrls.urlFor(req, '/')).host,
      room_name: room,
      room_alias: room,
      guest_pin: '0000',
      queue_position: 1,
      status: 'session_granted',
      status_date: date,
      created_date: date,
    }
  }

  createCall(sessionId: string, body: unknown, now = new Date()): VideoCallResponse {
    const session = this.sessionIdOf(sessionId)
    const clientCallId = requiredField(body, 'client_call_id')
    const status = requiredField(body, 'status')
    return {
      call_id: this.nextCallId++,
      session_id: session,
      client_call_id: clientCallId,
      status: status.toLowerCase(),
      status_date: epochSeconds(now),
    }
  }

  /**
   * The range is a fake convention so the id can be echoed as a JSON number.
   * @throws HttpException 400 when `id` is not a non-negative safe integer.
   */
  sessionIdOf(id: string): number {
    const value = Number(id)
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(value)) throw badRequest('Bad Request')
    return value
  }

  destinations(): VideoDestination[] {
    return DESTINATIONS.map((destination) => ({ ...destination }))
  }
}
