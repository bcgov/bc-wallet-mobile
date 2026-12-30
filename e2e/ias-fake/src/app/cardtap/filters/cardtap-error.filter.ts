import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { CardtapError } from '../errors/cardtap.error.js'

/** Typed and applied per controller, so it cannot swallow a scenario fault or another module's error. */
@Catch(CardtapError)
export class CardtapErrorFilter implements ExceptionFilter<CardtapError> {
  catch({ status }: CardtapError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(status).end()
  }
}
