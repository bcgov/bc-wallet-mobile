import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'

import { requestLogger } from './common/middleware/request-logger.middleware.js'

// Case and trailing slash match Express's own routing, so the exact paths cannot be skipped by spelling.
const VERIFICATION_CREATE = /^\/evidence\/v1\/verifications\/?$/i
const UPLOAD = /^\/evidence\/v1\/uploads\/[^/]+\/?$/i

/** Runs ahead of Nest's body parsers, which are registered when the app initialises. */
const evidenceBodyPolicy = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.method === 'POST' && VERIFICATION_CREATE.test(req.path)) {
    // Verification create takes no body; the app posts the literal `null`, which the strict parser refuses.
    req.resume().once('end', next)
  } else if (req.method === 'PUT' && UPLOAD.test(req.path)) {
    // Without these headers body-parser sees no body and leaves the stream raw for the upload handler, whatever the type.
    delete req.headers['content-length']
    delete req.headers['transfer-encoding']
    next()
  } else {
    next()
  }
}

/** App-level setup shared by main.ts and the e2e app factory. */
export const configureApp = (app: NestExpressApplication): void => {
  // Behind a tunnel or proxy, X-Forwarded-Proto/Host shape the advertised URLs.
  app.set('trust proxy', true)
  app.use(requestLogger)
  app.use(evidenceBodyPolicy)
}
