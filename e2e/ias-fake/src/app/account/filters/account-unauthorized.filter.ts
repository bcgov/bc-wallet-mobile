import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { AccountUnauthorizedError } from '../errors/account-unauthorized.error.js'
import { setAccountPageHeaders } from '../page-headers.js'
import { unauthorizedPage } from '../services/account-pages.js'

/** Typed and applied per controller, so it cannot swallow a scenario fault or another module's error. */
@Catch(AccountUnauthorizedError)
export class AccountUnauthorizedFilter implements ExceptionFilter<AccountUnauthorizedError> {
  catch(_error: AccountUnauthorizedError, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    setAccountPageHeaders(res)
    res.status(401).send(unauthorizedPage())
  }
}
