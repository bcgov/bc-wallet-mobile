import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import type { Response } from 'express'
import { Observable } from 'rxjs'

export const MAX_HOLD_MS = Symbol('MAX_HOLD_MS')
/** Above the app's 90 s request timeout, so a hang outlasts it. */
export const DEFAULT_MAX_HOLD_MS = 120_000

/** Ends a delayed call whose handler must not run. Caught by ScenarioFaultFilter, which writes nothing. */
export class HoldCancelledException extends Error {}

type Hold = { clientId: string | undefined; abort: () => void }
type HoldOutcome = { elapsed: () => void; cancelled: () => void }

/** Owns every timer and held socket a transport fault creates, so a wait can always be ended. */
@Injectable()
export class TransportFaultService implements OnModuleDestroy {
  private readonly logger = new Logger('Scenario')
  private readonly holds = new Set<Hold>()
  private closing = false

  constructor(@Inject(MAX_HOLD_MS) readonly maxHoldMs: number) {}

  /** Emits once and completes after `ms`; errors with HoldCancelledException if the wait ends any other way. */
  delay(res: Response, ms: number, clientId: string | undefined): Observable<void> {
    return new Observable<void>((subscriber) =>
      this.hold(res, ms, clientId, {
        elapsed: () => {
          subscriber.next()
          subscriber.complete()
        },
        cancelled: () => {
          this.logger.log(`latency abandoned ${this.describe(res)}`)
          subscriber.error(new HoldCancelledException())
        },
      })
    )
  }

  /** Holds the call with no response; destroys its socket after `maxHoldMs`. */
  hang(res: Response, clientId: string | undefined): void {
    this.logger.log(`hang ${this.describe(res)}`)
    this.hold(res, this.maxHoldMs, clientId, { elapsed: () => res.req.socket.destroy(), cancelled: () => undefined })
  }

  /** Destroys the socket, so the client gets a connection reset and no response. */
  drop(res: Response): void {
    this.logger.log(`drop ${this.describe(res)}`)
    res.req.socket.destroy()
  }

  /** Ends every hold, or only those attributed to `clientId`. */
  cancel(clientId?: string): void {
    for (const hold of this.holds) {
      if (clientId === undefined || hold.clientId === clientId) hold.abort()
    }
  }

  onModuleDestroy(): void {
    this.closing = true
    this.cancel()
  }

  /**
   * Returns the release function, which is also the Observable teardown. It watches the request's
   * socket, not `res`: a pipelined response queued behind an unfinished one never gets `close`.
   */
  private hold(res: Response, ms: number, clientId: string | undefined, { elapsed, cancelled }: HoldOutcome) {
    const { socket } = res.req
    if (this.closing || socket.destroyed) {
      socket.destroy()
      cancelled()
      return () => undefined
    }

    let released = false
    const entry: Hold = {
      clientId,
      abort: () => {
        release()
        socket.destroy()
        cancelled()
      },
    }
    const onClose = () => {
      release()
      cancelled()
    }
    const timer = setTimeout(() => {
      release()
      elapsed()
    }, ms)
    const release = () => {
      if (released) return
      released = true
      clearTimeout(timer)
      socket.off('close', onClose)
      this.holds.delete(entry)
    }

    socket.once('close', onClose)
    this.holds.add(entry)
    return release
  }

  private describe(res: Response) {
    return `${res.req.method} ${res.req.originalUrl}`
  }
}
