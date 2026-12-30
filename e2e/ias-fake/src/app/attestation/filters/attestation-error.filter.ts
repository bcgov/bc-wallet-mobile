import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { AttestationError } from '../errors/attestation.error.js'

/** Typed and applied per controller, so it cannot swallow a scenario fault or another module's error. */
@Catch(AttestationError)
export class AttestationErrorFilter implements ExceptionFilter<AttestationError> {
  catch({ status }: AttestationError, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(status).end()
  }
}
