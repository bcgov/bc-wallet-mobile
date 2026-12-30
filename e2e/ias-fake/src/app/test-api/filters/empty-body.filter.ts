import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

/** Thrown for a response that is a status and no body; not an HttpException, so Nest's JSON filter ignores it. */
export class EmptyBodyException extends Error {
  constructor(readonly status: number) {
    super(`empty ${status}`)
  }
}

@Catch(EmptyBodyException)
export class EmptyBodyFilter implements ExceptionFilter<EmptyBodyException> {
  catch({ status }: EmptyBodyException, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(status).end()
  }
}
