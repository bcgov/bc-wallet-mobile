import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common'
import type { Response } from 'express'

import { skewedHttpDate } from '../date-skew.js'
import type { ResponseFault, TransportFault } from '../repositories/scenario.repository.js'
import { HoldCancelledException, TransportFaultService } from '../services/transport-fault.service.js'

/** Thrown by the interceptor to short-circuit a handler with an injected fault. */
export class ScenarioFaultException extends Error {
  constructor(
    readonly fault: ResponseFault | Extract<TransportFault, { kind: 'drop' | 'hang' }>,
    readonly clientId?: string
  ) {
    super(`scenario fault ${fault.kind ?? fault.status}`)
  }
}

/**
 * Writes the fault with `res.end` rather than `res.json`: Express rewrites a 2xx to 304
 * for a fresh conditional request and adds an ETag, and either would corrupt a fault.
 */
@Catch(ScenarioFaultException, HoldCancelledException)
export class ScenarioFaultFilter implements ExceptionFilter<ScenarioFaultException | HoldCancelledException> {
  constructor(private readonly transport: TransportFaultService) {}

  catch(exception: ScenarioFaultException | HoldCancelledException, host: ArgumentsHost) {
    // The socket is closed, by the client or by the hold's cancel, so there is nothing to write.
    if (exception instanceof HoldCancelledException) return

    const { fault, clientId } = exception
    const res = host.switchToHttp().getResponse<Response>()
    if (fault.kind === 'drop') return this.transport.drop(res)
    if (fault.kind === 'hang') return this.transport.hang(res, clientId)

    for (const [name, value] of Object.entries(fault.headers)) res.setHeader(name, value)
    if (fault.date_skew_minutes !== undefined) res.setHeader('Date', skewedHttpDate(fault.date_skew_minutes))
    res.status(fault.status)

    if (fault.body === undefined) {
      res.end()
      return
    }
    const hasContentType = Object.keys(fault.headers).some((name) => name.toLowerCase() === 'content-type')
    if (typeof fault.body === 'string') {
      if (!hasContentType) res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.end(fault.body)
      return
    }
    if (!hasContentType) res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(fault.body))
  }
}
