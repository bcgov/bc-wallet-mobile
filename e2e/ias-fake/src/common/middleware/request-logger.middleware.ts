import { Logger } from '@nestjs/common'
import type { NextFunction, Request, Response } from 'express'

const logger = new Logger('HTTP')

// Plain Express middleware, not an interceptor: interceptors skip unmatched routes.
export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
  const start = performance.now()
  res.on('finish', () => {
    const ms = Math.round(performance.now() - start)
    logger.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`)
  })
  next()
}
