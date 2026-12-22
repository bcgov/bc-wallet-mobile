import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { EvidenceError } from '../errors/evidence.error.js'

/** Typed and applied per controller, so it cannot swallow a scenario fault or another module's error. */
@Catch(EvidenceError)
export class EvidenceErrorFilter implements ExceptionFilter<EvidenceError> {
  catch({ status, body }: EvidenceError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>().status(status)
    if (body === undefined) res.end()
    else if (typeof body === 'string') res.type('text/plain').send(body)
    else res.json(body)
  }
}
