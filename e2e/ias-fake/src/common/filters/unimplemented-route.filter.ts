import { ArgumentsHost, Catch, HttpStatus, Logger, NotFoundException } from '@nestjs/common'
import { BaseExceptionFilter } from '@nestjs/core'
import type { Request, Response } from 'express'

/**
 * Answers IAS calls the fake has no route for with 404 {error:"not_implemented"}
 * and logs them, so a spec run shows which endpoints the app needs next.
 * A 404 thrown by a matched route passes through unchanged.
 */
@Catch(NotFoundException)
export class UnimplementedRouteFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('Unimplemented')

  catch(exception: NotFoundException, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request>()
    // Express sets req.route only when a route matched.
    if (req.route) return super.catch(exception, host)

    this.logger.warn(`${req.method} ${req.originalUrl} ${summarizeBody(req)}`.trimEnd())
    host.switchToHttp().getResponse<Response>().status(HttpStatus.NOT_FOUND).json({ error: 'not_implemented' })
  }
}

const MAX_KEYS = 10

const hasKeys = (body: unknown): body is object => typeof body === 'object' && body !== null && !Buffer.isBuffer(body)

// Shape only (content type, size, top-level keys), never values: bodies carry JWTs and images.
export const summarizeBody = (req: Request): string => {
  const contentType = req.get('content-type')
  if (!contentType) return ''
  const parts = [contentType.split(';')[0]]
  const length = req.get('content-length')
  if (length) parts.push(`${length}B`)
  const body: unknown = req.body
  if (hasKeys(body)) {
    const keys = Object.keys(body)
    const shown = keys.slice(0, MAX_KEYS).join(',')
    parts.push(`keys=[${shown}${keys.length > MAX_KEYS ? `,+${keys.length - MAX_KEYS}` : ''}]`)
  }
  return `body: ${parts.join(' ')}`
}
