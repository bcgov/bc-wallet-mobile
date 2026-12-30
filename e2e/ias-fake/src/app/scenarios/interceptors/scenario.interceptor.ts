import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request, Response } from 'express'
import { map, Observable, switchMap, tap, throwError } from 'rxjs'

import { RouteName } from '../../../common/route-name/route-name.decorator.js'
import { isCryptoFaultKind } from '../../crypto/services/crypto-fault.parser.js'
import { CryptoFaultService } from '../../crypto/services/crypto-fault.service.js'
import { skewedHttpDate } from '../date-skew.js'
import { ScenarioFaultException } from '../filters/scenario-fault.filter.js'
import { mergePatch } from '../patch-fault.js'
import type { CryptoFault, Fault } from '../repositories/scenario.repository.js'
import { ScenariosService } from '../services/scenarios.service.js'
import { TransportFaultService } from '../services/transport-fault.service.js'

const isCryptoFault = (fault: Fault): fault is CryptoFault => isCryptoFaultKind(fault.kind)

/**
 * The one place a fault is applied and a call is logged, keyed by the handler's
 * `RouteName`, so no controller carries fault code.
 */
@Injectable()
export class ScenarioInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly scenarios: ScenariosService,
    private readonly transport: TransportFaultService,
    private readonly cryptoFaults: CryptoFaultService
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const route = this.reflector.getAllAndOverride<string | undefined>(RouteName, [
      context.getHandler(),
      context.getClass(),
    ])
    if (route === undefined) return next.handle()

    const http = context.switchToHttp()
    const req = http.getRequest<Request>()
    const res = http.getResponse<Response>()

    const { clientId, scenarioId, fault } = this.scenarios.apply(route, req)
    const complete = this.scenarios.openLogEntry(clientId, {
      time: new Date().toISOString(),
      method: req.method,
      route,
      path: req.path,
      scenario: scenarioId ?? null,
    })
    // `finish` only: a connection that closes first keeps a null status.
    res.once('finish', () => complete(res.statusCode))

    if (!fault) return next.handle()
    if (fault.kind === 'latency') {
      return this.transport.delay(res, fault.ms, clientId).pipe(switchMap(() => next.handle()))
    }
    if (fault.kind === 'no_date') {
      res.sendDate = false
      return next.handle()
    }
    if (fault.kind === 'date_skew') {
      // Read the clock when the handler is done, so a slow handler does not age the skew.
      const shiftDate = () => res.setHeader('Date', skewedHttpDate(fault.minutes))
      return next.handle().pipe(tap({ next: shiftDate, error: shiftDate }))
    }
    if (fault.kind === 'patch') return next.handle().pipe(map((body: unknown) => mergePatch(body, fault.merge)))
    if (isCryptoFault(fault)) return this.cryptoFaults.around(fault, () => next.handle())
    return throwError(() => new ScenarioFaultException(fault, clientId))
  }
}
