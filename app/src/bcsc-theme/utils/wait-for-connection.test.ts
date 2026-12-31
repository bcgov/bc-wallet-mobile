import { mockNetwork } from '../../../__mocks__/helpers/netinfo'
import { waitForConnection } from './wait-for-connection'

const TIMEOUT_MS = 30_000

describe('waitForConnection', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('resolves true at once when the device is already connected, and stops listening', async () => {
    const network = mockNetwork({ isConnected: true })

    await expect(waitForConnection(TIMEOUT_MS)).resolves.toBe(true)

    // NetInfo calls the listener before addEventListener returns: it must still be removed
    expect(network.listenerCount).toBe(0)
    expect(jest.getTimerCount()).toBe(0)
  })

  it('waits while offline and resolves true once the connection comes back', async () => {
    const network = mockNetwork({ isConnected: false })
    const settled = jest.fn()

    const waiting = waitForConnection(TIMEOUT_MS).then(settled)
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS / 2)
    network.setConnected(false)
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS / 2 - 1)

    expect(settled).not.toHaveBeenCalled()

    network.setConnected(true)
    await waiting

    expect(settled).toHaveBeenCalledWith(true)
    expect(network.listenerCount).toBe(0)
    expect(jest.getTimerCount()).toBe(0)
  })

  it('resolves false when still offline after the timeout, and stops listening', async () => {
    const network = mockNetwork({ isConnected: false })

    const waiting = waitForConnection(TIMEOUT_MS)
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS)

    await expect(waiting).resolves.toBe(false)
    expect(network.listenerCount).toBe(0)
  })

  it('treats a connected device as online even when NetInfo reports the internet unreachable', async () => {
    mockNetwork({ isConnected: true, isInternetReachable: false })

    await expect(waitForConnection(TIMEOUT_MS)).resolves.toBe(true)
  })
})
