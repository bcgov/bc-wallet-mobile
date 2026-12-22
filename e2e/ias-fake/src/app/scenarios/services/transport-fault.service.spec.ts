import { Logger } from '@nestjs/common'
import type { Response } from 'express'
import { EventEmitter } from 'node:events'

import { DEFAULT_MAX_HOLD_MS, HoldCancelledException, TransportFaultService } from './transport-fault.service.js'

class StubSocket extends EventEmitter {
  destroyed = false
  readonly destroy = vi.fn(() => {
    this.destroyed = true
  })
}

class StubResponse {
  readonly socket = new StubSocket()
  readonly req = { method: 'GET', originalUrl: '/device/jwk', socket: this.socket }
  get destroy() {
    return this.socket.destroy
  }
  get closeListeners() {
    return this.socket.listenerCount('close')
  }
  close() {
    this.socket.emit('close')
  }
}

type Seen = { values: number; completed: number; errors: unknown[] }

describe('TransportFaultService', () => {
  let service: TransportFaultService

  const respond = () => new StubResponse()
  const subscribe = (service: TransportFaultService, res: StubResponse, ms: number, clientId?: string) => {
    const seen: Seen = { values: 0, completed: 0, errors: [] }
    const subscription = service.delay(res as unknown as Response, ms, clientId).subscribe({
      next: () => seen.values++,
      complete: () => seen.completed++,
      error: (error: unknown) => seen.errors.push(error),
    })
    return { seen, subscription }
  }
  const hang = (service: TransportFaultService, res: StubResponse, clientId?: string) =>
    service.hang(res as unknown as Response, clientId)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
    service = new TransportFaultService(1000)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('caps a wait at 120 seconds by default, above the 90 second client timeout', () => {
    expect(DEFAULT_MAX_HOLD_MS).toBe(120_000)
  })

  describe('delay', () => {
    it('emits once and completes at the delay, then leaves no timer or listener', () => {
      const res = respond()
      const { seen } = subscribe(service, res, 100)

      vi.advanceTimersByTime(99)
      expect(seen).toEqual({ values: 0, completed: 0, errors: [] })
      vi.advanceTimersByTime(1)
      expect(seen).toEqual({ values: 1, completed: 1, errors: [] })
      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
      expect(res.destroy).not.toHaveBeenCalled()
    })

    it('errors once when the client closes, without emitting or destroying', () => {
      const res = respond()
      const { seen } = subscribe(service, res, 100)

      res.close()
      res.close()
      service.cancel()
      vi.advanceTimersByTime(1000)

      expect(seen.values).toBe(0)
      expect(seen.errors).toHaveLength(1)
      expect(seen.errors[0]).toBeInstanceOf(HoldCancelledException)
      expect(res.destroy).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
    })

    it('leaves no timer or listener when unsubscribed early', () => {
      const res = respond()
      const { seen, subscription } = subscribe(service, res, 100)

      subscription.unsubscribe()
      service.cancel()

      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
      expect(res.destroy).not.toHaveBeenCalled()
      expect(seen).toEqual({ values: 0, completed: 0, errors: [] })
    })

    it('logs an abandoned delay', () => {
      const log = vi.spyOn(Logger.prototype, 'log')
      const res = respond()
      subscribe(service, res, 100)
      res.close()
      expect(log).toHaveBeenCalledWith('latency abandoned GET /device/jwk')
    })
  })

  describe('a socket that is already destroyed', () => {
    it('cancels a delay at once, and ends a hang, without a timer', () => {
      const delayed = respond()
      const hung = respond()
      delayed.socket.destroyed = true
      hung.socket.destroyed = true
      const { seen } = subscribe(service, delayed, 100)
      hang(service, hung)

      expect(seen.values).toBe(0)
      expect(seen.errors[0]).toBeInstanceOf(HoldCancelledException)
      expect(vi.getTimerCount()).toBe(0)
      expect(delayed.closeListeners).toBe(0)
      expect(hung.closeListeners).toBe(0)
    })
  })

  describe('hang', () => {
    it('destroys the response once at the cap', () => {
      const res = respond()
      hang(service, res)

      vi.advanceTimersByTime(999)
      expect(res.destroy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(res.destroy).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
    })

    it('does not destroy later when the client closes first', () => {
      const res = respond()
      hang(service, res)

      res.close()
      vi.advanceTimersByTime(5000)

      expect(res.destroy).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('cancel', () => {
    it("ends only the named client's holds, and everything with no argument", () => {
      const mine = respond()
      const other = respond()
      const anonymous = respond()
      const hung = respond()
      const { seen: mineSeen } = subscribe(service, mine, 500, 'a')
      const { seen: otherSeen } = subscribe(service, other, 500, 'b')
      const { seen: anonymousSeen } = subscribe(service, anonymous, 500)
      hang(service, hung, 'a')

      service.cancel('a')
      expect(mine.destroy).toHaveBeenCalledTimes(1)
      expect(hung.destroy).toHaveBeenCalledTimes(1)
      expect(mineSeen.errors[0]).toBeInstanceOf(HoldCancelledException)
      expect(other.destroy).not.toHaveBeenCalled()
      expect(anonymous.destroy).not.toHaveBeenCalled()

      vi.advanceTimersByTime(500)
      expect(otherSeen).toMatchObject({ values: 1, completed: 1 })
      expect(anonymousSeen).toMatchObject({ values: 1, completed: 1 })

      const later = respond()
      const { seen: laterSeen } = subscribe(service, later, 500, 'b')
      const laterAnonymous = respond()
      const { seen: laterAnonymousSeen } = subscribe(service, laterAnonymous, 500)
      service.cancel()
      expect(later.destroy).toHaveBeenCalledTimes(1)
      expect(laterAnonymous.destroy).toHaveBeenCalledTimes(1)
      expect(laterSeen.errors).toHaveLength(1)
      expect(laterAnonymousSeen.errors).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('drop', () => {
    it('destroys the response at once', () => {
      const res = respond()
      service.drop(res as unknown as Response)
      expect(res.destroy).toHaveBeenCalledTimes(1)
    })
  })

  describe('shutdown', () => {
    it('destroys every held response and leaves no timer', () => {
      const delayed = respond()
      const hung = respond()
      const { seen } = subscribe(service, delayed, 500)
      hang(service, hung)

      service.onModuleDestroy()

      expect(delayed.destroy).toHaveBeenCalledTimes(1)
      expect(hung.destroy).toHaveBeenCalledTimes(1)
      expect(seen.errors[0]).toBeInstanceOf(HoldCancelledException)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('destroys a late hang at once and starts no timer', () => {
      service.onModuleDestroy()
      const res = respond()
      hang(service, res)

      expect(res.destroy).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
    })

    it('destroys a late delay at once, errors, and starts no timer', () => {
      service.onModuleDestroy()
      const res = respond()
      const { seen } = subscribe(service, res, 100)

      expect(res.destroy).toHaveBeenCalledTimes(1)
      expect(seen.values).toBe(0)
      expect(seen.errors[0]).toBeInstanceOf(HoldCancelledException)
      expect(vi.getTimerCount()).toBe(0)
      expect(res.closeListeners).toBe(0)
    })
  })
})
