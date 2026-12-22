import { Injectable } from '@nestjs/common'
import type { Request } from 'express'

import { AppConfig } from '../../config/app-config.js'

/**
 * Builds every URL the fake advertises (issuer, discovery endpoints, jwks_uri).
 * One running fake serves the iOS Simulator (localhost) and the Android
 * emulator (10.0.2.2) at once, so the base comes from the request's protocol
 * and Host header unless PUBLIC_BASE_URL overrides it.
 */
@Injectable()
export class PublicUrlService {
  constructor(private readonly config: AppConfig) {}

  baseUrlFor(req: Request): string {
    return this.config.publicBaseUrlOverride ?? baseUrlFromRequest(req)
  }

  /** Absolute URL for `path` as seen by the caller of `req`, e.g. urlFor(req, '/device/token'). */
  urlFor(req: Request, path: string): string {
    return `${this.baseUrlFor(req)}${path.startsWith('/') ? '' : '/'}${path}`
  }
}

// Express 5 req.host keeps the port and, with trust proxy, honours X-Forwarded-Host.
export const baseUrlFromRequest = (req: Request): string => `${req.protocol}://${req.host}`
