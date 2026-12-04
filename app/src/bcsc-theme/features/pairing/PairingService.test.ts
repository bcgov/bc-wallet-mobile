import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { PairingService } from './PairingService'
import { PAIRING_EXPIRY_LEEWAY_MS, PairingNavigationEvent, PairingPayload } from './types'

describe('PairingService', () => {
  let logger: { info: jest.Mock; debug: jest.Mock }

  beforeEach(() => {
    logger = {
      info: jest.fn(),
      debug: jest.fn(),
    }
  })

  it('notifies pending state listener on construction', () => {
    const service = new PairingService(logger as any)
    const pendingStates: boolean[] = []

    service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))

    expect(pendingStates).toEqual([false])
  })

  it('buffers pairing request and notifies pending state when no navigation listener', () => {
    const service = new PairingService(logger as any)
    const pendingStates: boolean[] = []

    service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'deep-link',
    }

    service.handlePairing(request)

    expect(service.hasPendingPairing).toBe(true)
    expect(pendingStates).toEqual([false, true])
  })

  it('emits navigation immediately when listener is registered', () => {
    const service = new PairingService(logger as any)
    const navEvents: PairingNavigationEvent[] = []

    service.onNavigationRequest((event) => navEvents.push(event))

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'fcm',
    }

    service.handlePairing(request)

    expect(navEvents).toHaveLength(1)
    expect(navEvents[0]).toMatchObject({
      screen: expect.stringContaining(BCSCScreens.ServiceLogin),
      params: { serviceTitle: 'Test Service', pairingCode: 'CODE123' },
    })
    expect(service.hasPendingPairing).toBe(false)
  })

  it('consumes and clears pending pairing', () => {
    const service = new PairingService(logger as any)
    const pendingStates: boolean[] = []

    service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'deep-link',
    }

    service.handlePairing(request)

    const consumed = service.consumePendingPairing()

    expect(consumed).toEqual({ serviceTitle: 'Test Service', pairingCode: 'CODE123', source: 'deep-link' })
    expect(service.hasPendingPairing).toBe(false)
    expect(pendingStates).toEqual([false, true, false])
  })

  it('returns null when consuming with no pending pairing', () => {
    const service = new PairingService(logger as any)

    expect(service.consumePendingPairing()).toBeNull()
    expect(service.hasPendingPairing).toBe(false)
  })

  it('processes buffered pairing once navigation is ready', () => {
    const service = new PairingService(logger as any)
    const navEvents: PairingNavigationEvent[] = []
    const pendingStates: boolean[] = []

    service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'deep-link',
    }

    service.handlePairing(request)
    expect(service.hasPendingPairing).toBe(true)

    // Now register navigation listener
    service.onNavigationRequest((event) => navEvents.push(event))

    // Process the pending pairing
    service.processPendingPairing()

    expect(navEvents).toHaveLength(1)
    expect(navEvents[0]).toMatchObject({
      params: { serviceTitle: 'Test Service', pairingCode: 'CODE123' },
    })
    expect(service.hasPendingPairing).toBe(false)
    expect(pendingStates).toEqual([false, true, false])
  })

  it('clears pending state without processing', () => {
    const service = new PairingService(logger as any)
    const pendingStates: boolean[] = []

    service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'fcm',
    }

    service.handlePairing(request)
    service.clearPendingPairing()

    expect(service.hasPendingPairing).toBe(false)
    expect(pendingStates).toEqual([false, true, false])
  })

  it('unsubscribes navigation listener', () => {
    const service = new PairingService(logger as any)
    const navEvents: PairingNavigationEvent[] = []

    const unsubscribe = service.onNavigationRequest((event) => navEvents.push(event))
    unsubscribe()

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'deep-link',
    }

    service.handlePairing(request)

    // Navigation should be buffered since listener was removed
    expect(navEvents).toHaveLength(0)
    expect(service.hasPendingPairing).toBe(true)
  })

  it('unsubscribes pending state listener', () => {
    const service = new PairingService(logger as any)
    const pendingStates: boolean[] = []

    const unsubscribe = service.onPendingStateChange((hasPending) => pendingStates.push(hasPending))
    unsubscribe()

    const request: PairingPayload = {
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'deep-link',
    }

    service.handlePairing(request)

    // Should only have initial state, no update after unsubscribe
    expect(pendingStates).toEqual([false])
  })

  describe('expiry', () => {
    const NOW = 1_700_000_000_000
    const request = (expiresAt?: number): PairingPayload => ({
      serviceTitle: 'Test Service',
      pairingCode: 'CODE123',
      source: 'fcm',
      expiresAt,
    })

    // `NOW` is the expiry reference. The device clock reads it plus the leeway, the moment a request whose
    // `expiresAt` is `NOW` stops being accepted
    beforeEach(() => {
      jest.useFakeTimers().setSystemTime(NOW + PAIRING_EXPIRY_LEEWAY_MS)
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    it('accepts a request one millisecond before its leeway runs out', () => {
      const service = new PairingService(logger as any)
      const listener = jest.fn()
      service.onNavigationRequest(listener)

      service.handlePairing(request(NOW + 1))

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('drops a request once its leeway has run out', () => {
      const service = new PairingService(logger as any)
      const listener = jest.fn()
      service.onNavigationRequest(listener)

      service.handlePairing(request(NOW))

      expect(listener).not.toHaveBeenCalled()
      expect(service.hasPendingPairing).toBe(false)
    })

    it('consumes a buffered request that is still valid', () => {
      const service = new PairingService(logger as any)
      service.handlePairing(request(NOW + 1))

      expect(service.consumePendingPairing()).toEqual(request(NOW + 1))
    })

    it('returns null and clears a buffered request that expired while buffered', () => {
      const service = new PairingService(logger as any)
      service.handlePairing(request(NOW + 1000))

      jest.setSystemTime(NOW + 1000 + PAIRING_EXPIRY_LEEWAY_MS)

      expect(service.consumePendingPairing()).toBeNull()
      expect(service.hasPendingPairing).toBe(false)
    })

    it('does not emit a buffered request that expired while buffered', () => {
      const service = new PairingService(logger as any)
      service.handlePairing(request(NOW + 1000))
      const listener = jest.fn()
      service.onNavigationRequest(listener)

      jest.setSystemTime(NOW + 1000 + PAIRING_EXPIRY_LEEWAY_MS)
      service.processPendingPairing()

      expect(listener).not.toHaveBeenCalled()
      expect(service.hasPendingPairing).toBe(false)
    })

    it('emits a buffered request that is still valid', () => {
      const service = new PairingService(logger as any)
      service.handlePairing(request(NOW + 1000))
      const listener = jest.fn()
      service.onNavigationRequest(listener)

      service.processPendingPairing()

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('never expires a request without expiresAt', () => {
      const service = new PairingService(logger as any)
      const listener = jest.fn()
      service.onNavigationRequest(listener)

      jest.setSystemTime(NOW + 365 * 24 * 60 * 60 * 1000)
      service.handlePairing(request())

      expect(listener).toHaveBeenCalledTimes(1)
    })
  })
})
