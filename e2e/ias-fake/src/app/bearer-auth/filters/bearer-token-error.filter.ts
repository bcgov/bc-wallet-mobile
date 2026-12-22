import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { BearerTokenError } from '../errors/bearer-token.error.js'

/** Typed and applied per controller, so it cannot swallow a scenario fault or another module's error. */
@Catch(BearerTokenError)
export class BearerTokenErrorFilter implements ExceptionFilter<BearerTokenError> {
  catch({ body }: BearerTokenError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(401)
      .set({
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
        'WWW-Authenticate': `Bearer realm="openidconnect", error="${body.error}", error_description="${body.error_description}"`,
      })
      .json(body)
  }
}
