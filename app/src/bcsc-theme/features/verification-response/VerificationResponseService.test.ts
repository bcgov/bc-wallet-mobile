import { VerificationResponseService } from './VerificationResponseService'
import { VerificationResponseEvent } from './types'

describe('VerificationResponseService', () => {
  let logger: { info: jest.Mock; debug: jest.Mock; warn: jest.Mock }

  beforeEach(() => {
    logger = {
      info: jest.fn(),
      debug: jest.fn(),
      warn: jest.fn(),
    }
  })

  describe('handleRequestReviewed (send-video)', () => {
    it('buffers request_reviewed when nothing listens', () => {
      const service = new VerificationResponseService(logger as any)

      const result = service.handleRequestReviewed()

      expect(result).toBe(false) // Buffered, not emitted
      expect(service.hasPendingApproval).toBe(true)
    })

    it('emits at once when a listener is registered', () => {
      const service = new VerificationResponseService(logger as any)
      const events: VerificationResponseEvent[] = []

      service.onVerificationResponse((event) => events.push(event))

      const result = service.handleRequestReviewed()

      expect(result).toBe(true) // Emitted immediately
      expect(events).toHaveLength(1)
      expect(events[0]).toEqual({ eventType: 'request_reviewed' })
      expect(service.hasPendingApproval).toBe(false)
    })
  })

  describe('processPendingApproval', () => {
    it('keeps only the most recent buffered event and emits it once', () => {
      // The buffer is deliberately a single slot, not a queue: a second notification arriving
      // with no listener overwrites the first rather than queueing behind it.
      const service = new VerificationResponseService(logger as any)
      const events: VerificationResponseEvent[] = []

      service.handleRequestReviewed()
      service.handleRequestReviewed()

      service.onVerificationResponse((event) => events.push(event))

      expect(service.processPendingApproval()).toBe('request_reviewed')
      expect(events).toHaveLength(1)
      expect(service.processPendingApproval()).toBeNull()
      expect(events).toHaveLength(1)
    })

    it('processes a buffered request_reviewed once a listener is registered', () => {
      const service = new VerificationResponseService(logger as any)
      const events: VerificationResponseEvent[] = []

      service.handleRequestReviewed()
      expect(service.hasPendingApproval).toBe(true)

      // Now register a listener
      service.onVerificationResponse((event) => events.push(event))

      // Process the pending approval
      const result = service.processPendingApproval()

      expect(result).toBe('request_reviewed')
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        eventType: 'request_reviewed',
      })
    })

    it('returns null when processing with no pending approval', () => {
      const service = new VerificationResponseService(logger as any)

      const result = service.processPendingApproval()

      expect(result).toBeNull()
    })
  })

  it('unsubscribes a listener', () => {
    const service = new VerificationResponseService(logger as any)
    const events: VerificationResponseEvent[] = []

    const unsubscribe = service.onVerificationResponse((event) => events.push(event))
    unsubscribe()

    service.handleRequestReviewed()

    // Buffered, since the listener was removed
    expect(events).toHaveLength(0)
    expect(service.hasPendingApproval).toBe(true)
  })

  it('fans out to every registered listener', () => {
    const service = new VerificationResponseService(logger as any)
    const firstEvents: VerificationResponseEvent[] = []
    const secondEvents: VerificationResponseEvent[] = []

    service.onVerificationResponse((event) => firstEvents.push(event))
    service.onVerificationResponse((event) => secondEvents.push(event))

    service.handleRequestReviewed()

    expect(firstEvents).toHaveLength(1)
    expect(secondEvents).toHaveLength(1)
    expect(firstEvents[0]).toEqual(secondEvents[0])
  })
})
