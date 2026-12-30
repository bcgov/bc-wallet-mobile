import type { CallHandler, ExecutionContext } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import { lastValueFrom, map, of, throwError, timer } from 'rxjs'

import type { CryptoFaultService } from '../../crypto/services/crypto-fault.service.js'
import { skewedHttpDate } from '../date-skew.js'
import type { ScenariosService } from '../services/scenarios.service.js'
import type { TransportFaultService } from '../services/transport-fault.service.js'
import { ScenarioInterceptor } from './scenario.interceptor.js'

describe('ScenarioInterceptor date_skew', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads the clock when the handler emits, not when it starts', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.UTC(2026, 11, 7, 12, 0, 0))
    const res = { setHeader: vi.fn(), once: vi.fn() }
    const interceptor = new ScenarioInterceptor(
      { getAllAndOverride: () => 'cardtap_status' } as unknown as Reflector,
      {
        apply: () => ({ fault: { kind: 'date_skew', minutes: 6 } }),
        openLogEntry: () => vi.fn(),
      } as unknown as ScenariosService,
      {} as TransportFaultService,
      {} as CryptoFaultService
    )
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ method: 'GET', path: '/x' }), getResponse: () => res }),
    } as unknown as ExecutionContext
    const slowHandler = { handle: () => timer(90_000).pipe(map(() => 'body')) } as CallHandler

    const result = lastValueFrom(interceptor.intercept(context, slowHandler))
    expect(res.setHeader).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(90_000)

    expect(await result).toBe('body')
    expect(res.setHeader).toHaveBeenCalledWith('Date', skewedHttpDate(6, Date.UTC(2026, 11, 7, 12, 1, 30)))
  })
})

describe('ScenarioInterceptor patch', () => {
  const interceptWith = (handler: CallHandler) => {
    const interceptor = new ScenarioInterceptor(
      { getAllAndOverride: () => 'device_authorization' } as unknown as Reflector,
      {
        apply: () => ({ fault: { kind: 'patch', merge: { expires_in: 60, nested: { b: 2 } } } }),
        openLogEntry: () => vi.fn(),
      } as unknown as ScenariosService,
      {} as TransportFaultService,
      {} as CryptoFaultService
    )
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', path: '/x' }),
        getResponse: () => ({ once: vi.fn() }),
      }),
    } as unknown as ExecutionContext
    return interceptor.intercept(context, handler)
  }

  it('emits the handler body with the merge applied', async () => {
    const body = { expires_in: 604800, nested: { a: 1 }, keep: true }

    expect(await lastValueFrom(interceptWith({ handle: () => of(body) }))).toEqual({
      expires_in: 60,
      nested: { a: 1, b: 2 },
      keep: true,
    })
    expect(body).toEqual({ expires_in: 604800, nested: { a: 1 }, keep: true })
  })

  it('rethrows a handler error unpatched', async () => {
    const error = new Error('boom')

    await expect(lastValueFrom(interceptWith({ handle: () => throwError(() => error) }))).rejects.toBe(error)
  })
})
