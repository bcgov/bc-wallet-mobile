import { AppError, ErrorRegistry } from '@/errors'
import { AppEventCode } from '@/events/appEventCode'
import * as Bifold from '@bifold/core'
import { Agent } from '@credo-ts/core'
import { act, renderHook, waitFor } from '@testing-library/react-native'

import * as agentService from './services/agent-service'
import useAgentSetupViewModel from './useAgentSetupViewModel'

jest.mock('@bifold/core')
jest.mock('@/configs/ledgers/indy/ledgerResolver', () => ({
  ledgerResolver: {
    checkForUpdates: jest.fn().mockResolvedValue(undefined),
    ledgers: [],
    remoteEnabled: false,
    set logger(_: unknown) {},
  },
}))
jest.mock('@/utils/PushNotificationsHelper', () => ({
  activate: jest.fn().mockResolvedValue(undefined),
  deactivate: jest.fn().mockResolvedValue(undefined),
}))
jest.mock('react-native-config', () => ({ Config: { INDY_VDR_PROXY_URL: '' } }))
jest.mock('./services/agent-service')

const mockedStore = (overrides: Record<string, unknown> = {}) => {
  const base = {
    authentication: { didAuthenticate: true },
    bcscSecure: { walletKey: 'wallet-key-hash' },
    preferences: { selectedMediator: 'https://mediator.example', walletName: 'BC Wallet', usePushNotifications: false },
    developer: { enableProxy: false },
    migration: { didMigrateToAskar: true },
    ...overrides,
  }
  return [base, jest.fn()]
}

const mockAgent = () =>
  ({
    didcomm: {
      mediationRecipient: { initiateMessagePickup: jest.fn().mockResolvedValue(undefined) },
    },
    initialize: jest.fn().mockResolvedValue(undefined),
    shutdown: jest.fn().mockResolvedValue(undefined),
    modules: {
      askar: { deleteStore: jest.fn().mockResolvedValue(undefined) },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), trace: jest.fn() }
const attestationMonitor = { start: jest.fn(), stop: jest.fn() }
const ocaBundleResolver = { checkForUpdates: jest.fn().mockResolvedValue(undefined) }
// shutdownAgent's third argument: the warm-up drain, handed over only while a warm-up is tracked
const warmCacheDrain = expect.any(Function)
const noWarmCacheDrain = undefined

describe('useAgentSetupViewModel', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest
      .mocked(Bifold.useServices)
      .mockReturnValue([logger, attestationMonitor, undefined, [], [], ocaBundleResolver] as never)
    jest.mocked(Bifold.useStore).mockReturnValue(mockedStore() as never)
    jest.mocked(Bifold.createLinkSecretIfRequired).mockResolvedValue(undefined as never)
    jest.mocked(agentService.loadCachedLedgers).mockResolvedValue(undefined)
    jest.mocked(agentService.buildAgent).mockReturnValue(mockAgent())
    jest.mocked(agentService.initializeAgent).mockResolvedValue(undefined)
    jest.mocked(agentService.restartAgent).mockResolvedValue(undefined)
    jest.mocked(agentService.warmCache).mockResolvedValue(undefined)
    jest.mocked(agentService.shutdownAgent).mockResolvedValue(undefined)
    jest.mocked(agentService.deleteWalletStore).mockResolvedValue(undefined)
    jest.mocked(agentService.purgeWalletStore).mockResolvedValue(undefined)
  })

  it('happy path: builds agent and reaches ready status', async () => {
    const { result } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.agent).not.toBeNull()
    expect(result.current.error).toBeNull()
    expect(agentService.buildAgent).toHaveBeenCalled()
    expect(agentService.warmCache).toHaveBeenCalled()
  })

  it('missing walletKey yields 2902 WALLET_SECRET_NOT_FOUND error', async () => {
    jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ bcscSecure: { walletKey: undefined } }) as never)

    const { result } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error).toBeInstanceOf(AppError)
    expect(result.current.error?.statusCode).toBe(2902)
    expect(result.current.error?.appEvent).toBe(AppEventCode.WALLET_SECRET_NOT_FOUND)
    expect(agentService.buildAgent).not.toHaveBeenCalled()
  })

  it('wraps non-AppError throws in 2901 AGENT_INITIALIZATION_ERROR', async () => {
    jest.mocked(agentService.buildAgent).mockImplementationOnce(() => {
      throw new Error('mediator unreachable')
    })

    const { result } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error?.statusCode).toBe(2901)
    expect(result.current.error?.appEvent).toBe(AppEventCode.AGENT_INITIALIZATION_ERROR)
    expect(result.current.error?.cause).toBeInstanceOf(Error)
  })

  it('preserves AppError thrown by service (does not re-wrap)', async () => {
    const thrownAppError = AppError.fromErrorDefinition(ErrorRegistry.AGENT_INITIALIZATION_ERROR, {
      cause: new Error('Mediator URL is required to build agent'),
    })
    jest.mocked(agentService.buildAgent).mockImplementationOnce(() => {
      throw thrownAppError
    })

    const { result } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error).toBe(thrownAppError)
  })

  it('retry resets status to initializing and re-runs init', async () => {
    jest.mocked(agentService.buildAgent).mockImplementationOnce(() => {
      throw new Error('first attempt fails')
    })

    const { result } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('error'))

    act(() => {
      result.current.retry()
    })

    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(agentService.buildAgent).toHaveBeenCalledTimes(2)
  })

  it('does not transition to ready when didAuthenticate flips false mid-init', async () => {
    let resolveInit: () => void = () => undefined
    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve
    })
    const newAgent = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValue(newAgent)
    jest.mocked(agentService.initializeAgent).mockReturnValue(initPromise)

    const store: Record<string, unknown> = {
      authentication: { didAuthenticate: true },
      bcscSecure: { walletKey: 'wallet-key-hash' },
      preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: false },
      developer: { enableProxy: false },
      migration: { didMigrateToAskar: true },
    }
    jest.mocked(Bifold.useStore).mockImplementation(() => [store as never, jest.fn()])

    const { result, rerender } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('initializing'))

    // Flip to unauthenticated while initialize() is still pending
    ;(store.authentication as Record<string, unknown>).didAuthenticate = false
    rerender({})

    // Now allow the in-flight initialize to resolve
    resolveInit()
    await new Promise((r) => setTimeout(r, 0))

    expect(result.current.status).toBe('idle')
    expect(result.current.agent).toBeNull()
  })

  it('stays idle while disabled and shuts the agent down when disabled again', async () => {
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useAgentSetupViewModel({ enabled }),
      {
        initialProps: { enabled: false },
      }
    )

    await new Promise((r) => setTimeout(r, 0))
    expect(result.current.status).toBe('idle')
    expect(agentService.buildAgent).not.toHaveBeenCalled()

    rerender({ enabled: true })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    const shutdownsBefore = jest.mocked(agentService.shutdownAgent).mock.calls.length

    rerender({ enabled: false })
    await waitFor(() => expect(result.current.status).toBe('idle'))

    expect(agentService.shutdownAgent).toHaveBeenCalledTimes(shutdownsBefore + 1)
    expect(result.current.agent).toBeNull()
  })

  it('shuts down old agent when restart returns undefined before building fresh', async () => {
    const agent1 = mockAgent()
    const agent2 = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValueOnce(agent1).mockReturnValueOnce(agent2)
    jest.mocked(agentService.restartAgent).mockResolvedValueOnce(undefined)

    const { result } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    act(() => {
      result.current.retry()
    })

    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
    expect(agentService.buildAgent).toHaveBeenCalledTimes(2)
  })

  it('shuts down stale agent on init failure so retry rebuilds fresh', async () => {
    const agent1 = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValue(agent1)
    jest.mocked(agentService.restartAgent).mockResolvedValueOnce(agent1)

    const { result } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    // Force pickup to fail on the next iteration so we land in catch with
    // agentRef.current still pointing at agent1.
    agent1.didcomm.mediationRecipient.initiateMessagePickup = jest
      .fn()
      .mockRejectedValueOnce(new Error('pickup failed'))

    act(() => {
      result.current.retry()
    })

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
  })

  it('shuts down partially-built agent when init step throws', async () => {
    const newAgent = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValue(newAgent)
    jest.mocked(agentService.initializeAgent).mockRejectedValue(new Error('initialize failed'))

    const { result } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(agentService.shutdownAgent).toHaveBeenCalledWith(newAgent, logger, noWarmCacheDrain)
  })

  it('shuts down agent built mid-init when didAuthenticate flips false', async () => {
    let resolveInit: () => void = () => undefined
    const initPromise = new Promise<void>((resolve) => {
      resolveInit = resolve
    })
    const newAgent = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValue(newAgent)
    jest.mocked(agentService.initializeAgent).mockReturnValue(initPromise)

    const store: Record<string, unknown> = {
      authentication: { didAuthenticate: true },
      bcscSecure: { walletKey: 'wallet-key-hash' },
      preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: false },
      developer: { enableProxy: false },
      migration: { didMigrateToAskar: true },
    }
    jest.mocked(Bifold.useStore).mockImplementation(() => [store as never, jest.fn()])

    const { result, rerender } = renderHook(() => useAgentSetupViewModel())

    await waitFor(() => expect(result.current.status).toBe('initializing'))
    ;(store.authentication as Record<string, unknown>).didAuthenticate = false
    rerender({})

    resolveInit()
    await waitFor(() => expect(agentService.shutdownAgent).toHaveBeenCalledWith(newAgent, logger, noWarmCacheDrain))
  })

  it('does not double-launch init when setStatus(initializing) re-renders mid-flight', async () => {
    // Regression test: previously `status` was in the effect dep array, so
    // setStatus('initializing') re-fired the effect and the cleanup reset
    // initializingRef before the in-flight run had a chance to bail, racing
    // a second restartAgent call on the same agent instance.
    const agent1 = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValueOnce(agent1)

    let resolveRestart: (val: Agent | undefined) => void = () => undefined
    const restartPromise = new Promise<Agent | undefined>((resolve) => {
      resolveRestart = resolve
    })
    jest.mocked(agentService.restartAgent).mockReturnValueOnce(restartPromise)

    const { result } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    act(() => {
      result.current.retry()
    })

    await waitFor(() => expect(result.current.status).toBe('initializing'))
    // Flush microtasks so any spurious re-fire would have launched a second run.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })

    expect(agentService.restartAgent).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveRestart(agent1)
    })
    await waitFor(() => expect(result.current.status).toBe('ready'))
  })

  describe('resetWallet', () => {
    it('shuts down live agent, deletes store, and triggers re-init', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await result.current.resetWallet()
      })

      expect(attestationMonitor.stop).toHaveBeenCalled()
      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
      expect(agentService.deleteWalletStore).toHaveBeenCalledWith(agent1)
      await waitFor(() => expect(result.current.status).toBe('ready'))
    })

    it('ignores a concurrent reset while one is in progress, then allows a later one', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      // Spam: fire two resets without awaiting the first. The second must no-op.
      await act(async () => {
        await Promise.all([result.current.resetWallet(), result.current.resetWallet()])
      })

      expect(agentService.shutdownAgent).toHaveBeenCalledTimes(1)
      expect(agentService.deleteWalletStore).toHaveBeenCalledTimes(1)

      // Once the reset + re-init settles the guard releases, so a fresh reset runs.
      await waitFor(() => expect(result.current.status).toBe('ready'))
      await act(async () => {
        await result.current.resetWallet()
      })
      expect(agentService.shutdownAgent).toHaveBeenCalledTimes(2)
      expect(agentService.deleteWalletStore).toHaveBeenCalledTimes(2)
    })

    it('deactivates push notifications before shutting down the agent', async () => {
      const { deactivate } = jest.requireMock('@/utils/PushNotificationsHelper')
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await result.current.resetWallet()
      })

      expect(deactivate).toHaveBeenCalledWith(agent1)
      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
    })

    it('purges the wallet store with the current secret when no live agent is available', async () => {
      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ authentication: { didAuthenticate: false } }) as never)

      const { result } = renderHook(() => useAgentSetupViewModel())
      expect(result.current.status).toBe('idle')

      await act(async () => {
        await result.current.resetWallet()
      })

      // Recovery deletes the on-disk store via a throwaway agent (purgeWalletStore),
      // keyed with the still-present wallet secret.
      expect(agentService.purgeWalletStore).toHaveBeenCalledTimes(1)
      expect(agentService.purgeWalletStore).toHaveBeenCalledWith(
        expect.objectContaining({ walletSecret: expect.objectContaining({ key: 'wallet-key-hash' }) })
      )
      expect(result.current.status).toBe('idle')
      expect(result.current.error).toBeNull()
    })

    it('skips the store purge when walletKey is missing and resets state', async () => {
      jest
        .mocked(Bifold.useStore)
        .mockReturnValue(
          mockedStore({ authentication: { didAuthenticate: false }, bcscSecure: { walletKey: undefined } }) as never
        )

      const { result } = renderHook(() => useAgentSetupViewModel())

      await act(async () => {
        await result.current.resetWallet()
      })

      expect(agentService.purgeWalletStore).not.toHaveBeenCalled()
      expect(result.current.status).toBe('idle')
      expect(result.current.error).toBeNull()
    })

    it('clears agent state even if deleteStore throws', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.deleteWalletStore).mockRejectedValueOnce(new Error('store gone'))
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await result.current.resetWallet().catch(() => undefined)
      })

      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
      // finally block clears state and retryCount triggers re-init
      await waitFor(() => expect(result.current.status).toBe('ready'))
    })
  })

  describe('teardownAgent', () => {
    it('shuts down the live agent, deletes the store, and nulls the agent', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await expect(result.current.teardownAgent()).resolves.toBe(true)
      })

      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
      expect(agentService.deleteWalletStore).toHaveBeenCalledWith(agent1)
      expect(result.current.agent).toBeNull()
      expect(result.current.status).toBe('idle')
    })

    it('does not trigger re-initialization (unlike resetWallet)', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await result.current.teardownAgent()
      })

      expect(result.current.status).toBe('idle')
      // Give any spurious re-init effect a chance to fire before asserting it didn't.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0))
      })
      expect(agentService.buildAgent).toHaveBeenCalledTimes(1)
      expect(result.current.status).toBe('idle')
      expect(result.current.agent).toBeNull()
    })

    it('stops both the attestation and credential-provisioning monitors before shutting down the agent', async () => {
      // The default harness stubs credentialProvisioningMonitor as undefined (position 3
      // of the useServices tuple), which every other test relies on. Override it here,
      // scoped to this test, so `credentialProvisioningMonitor?.stop()` is actually
      // exercised rather than silently no-op'd via optional chaining.
      const credentialProvisioningMonitor = { start: jest.fn(), stop: jest.fn() }
      jest
        .mocked(Bifold.useServices)
        .mockReturnValue([
          logger,
          attestationMonitor,
          credentialProvisioningMonitor,
          [],
          [],
          ocaBundleResolver,
        ] as never)

      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await result.current.teardownAgent()
      })

      // Ready-transition setup also calls refreshMonitors (stop+start, to rebind the
      // listener to the new agent), so each monitor's stop() is called twice in this
      // test: once during setup, once from teardownAgent. Take the LAST invocation —
      // shutdownAgent is only ever called from teardownAgent, so comparing against its
      // (single) call correctly isolates the teardown-phase stop from the earlier
      // setup-phase one instead of trivially comparing against the setup call.
      const lastCallOrder = (mock: jest.Mock) => mock.mock.invocationCallOrder.at(-1)

      expect(attestationMonitor.stop).toHaveBeenCalledTimes(2)
      expect(credentialProvisioningMonitor.stop).toHaveBeenCalledTimes(2)
      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)

      const stopOrder = lastCallOrder(attestationMonitor.stop)
      const provisioningStopOrder = lastCallOrder(credentialProvisioningMonitor.stop)
      const shutdownOrder = lastCallOrder(jest.mocked(agentService.shutdownAgent))
      expect(stopOrder).toBeLessThan(shutdownOrder as number)
      expect(provisioningStopOrder).toBeLessThan(shutdownOrder as number)
    })

    it('logs a warning and still nulls the agent when deleteWalletStore rejects', async () => {
      const agent1 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(agent1)
      jest.mocked(agentService.deleteWalletStore).mockRejectedValueOnce(new Error('store gone'))

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      await act(async () => {
        await expect(result.current.teardownAgent()).resolves.toBe(true)
      })

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('AgentTeardown: wallet store deleteStore() failed')
      )
      expect(result.current.agent).toBeNull()
      expect(result.current.status).toBe('idle')
    })

    it('is a no-op when there is no live agent', async () => {
      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ bcscSecure: { walletKey: undefined } }) as never)

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('error'))

      await act(async () => {
        await expect(result.current.teardownAgent()).resolves.toBe(false)
      })

      expect(agentService.shutdownAgent).not.toHaveBeenCalled()
      expect(agentService.deleteWalletStore).not.toHaveBeenCalled()
      expect(result.current.status).toBe('error')
    })

    it('reports true without touching the store while a wallet reset is running', async () => {
      // The reset owns the store delete, so a caller that purged on false would delete it by
      // URI under the live agent's open handle.
      const { deactivate } = jest.requireMock('@/utils/PushNotificationsHelper')
      let releaseDeactivate: () => void = () => undefined
      deactivate.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          releaseDeactivate = resolve
        })
      )

      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      let resetPromise: Promise<void> = Promise.resolve()
      act(() => {
        resetPromise = result.current.resetWallet()
      })

      await act(async () => {
        await expect(result.current.teardownAgent()).resolves.toBe(true)
      })
      expect(agentService.deleteWalletStore).not.toHaveBeenCalled()

      await act(async () => {
        releaseDeactivate()
        await resetPromise
      })
      expect(agentService.deleteWalletStore).toHaveBeenCalledTimes(1)
    })

    describe('while the agent is starting up', () => {
      const deferred = <T = void>() => {
        let resolve: (value: T) => void = () => undefined
        let reject: (reason: unknown) => void = () => undefined
        const promise = new Promise<T>((res, rej) => {
          resolve = res
          reject = rej
        })
        return { promise, resolve, reject }
      }

      // Calls teardownAgent without awaiting it and tracks whether it has settled
      const startTeardown = (teardownAgent: () => Promise<boolean>) => {
        const outcome: { settled: boolean; value?: boolean } = { settled: false }
        let promise: Promise<boolean> = Promise.resolve(false)
        act(() => {
          promise = teardownAgent().then((value) => {
            outcome.settled = true
            outcome.value = value
            return value
          })
        })
        return { outcome, promise }
      }

      it('waits for the in-flight agent to close before it resolves', async () => {
        const init = deferred()
        const close = deferred()
        const inFlightAgent = mockAgent()
        jest.mocked(agentService.buildAgent).mockReturnValue(inFlightAgent)
        jest.mocked(agentService.initializeAgent).mockReturnValue(init.promise)
        jest.mocked(agentService.shutdownAgent).mockReturnValue(close.promise)

        const statuses: string[] = []
        const { result } = renderHook(() => {
          const viewModel = useAgentSetupViewModel()
          statuses.push(viewModel.status)
          return viewModel
        })
        await waitFor(() => expect(agentService.initializeAgent).toHaveBeenCalled())

        const { outcome, promise } = startTeardown(result.current.teardownAgent)

        await act(async () => {
          init.resolve()
        })
        await waitFor(() =>
          expect(agentService.shutdownAgent).toHaveBeenCalledWith(inFlightAgent, logger, noWarmCacheDrain)
        )
        expect(outcome.settled).toBe(false)

        await act(async () => {
          close.resolve()
          await promise
        })

        expect(outcome.value).toBe(false)
        expect(agentService.deleteWalletStore).not.toHaveBeenCalled()
        expect(agentService.purgeWalletStore).not.toHaveBeenCalled()
        expect(Bifold.createLinkSecretIfRequired).not.toHaveBeenCalled()
        expect(result.current.status).toBe('idle')
        expect(result.current.agent).toBeNull()
        expect(statuses).not.toContain('ready')
      })

      it('waits for a failed start-up to close its agent', async () => {
        const close = deferred()
        jest.mocked(agentService.initializeAgent).mockRejectedValue(new Error('initialize failed'))
        jest.mocked(agentService.shutdownAgent).mockReturnValue(close.promise)

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(result.current.status).toBe('error'))

        const { outcome, promise } = startTeardown(result.current.teardownAgent)
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0))
        })
        expect(outcome.settled).toBe(false)

        await act(async () => {
          close.resolve()
          await promise
        })

        expect(outcome.value).toBe(false)
        expect(agentService.shutdownAgent).toHaveBeenCalledTimes(1)
        expect(result.current.status).toBe('idle')
      })

      it('does not wait for a start-up that has not built an agent', async () => {
        const ledgers = deferred<undefined>()
        jest.mocked(agentService.loadCachedLedgers).mockReturnValue(ledgers.promise)

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(agentService.loadCachedLedgers).toHaveBeenCalled())

        await act(async () => {
          await expect(result.current.teardownAgent()).resolves.toBe(false)
        })
        await act(async () => {
          ledgers.resolve(undefined)
          await new Promise((r) => setTimeout(r, 0))
        })

        expect(agentService.buildAgent).not.toHaveBeenCalled()
        expect(result.current.status).toBe('idle')
      })

      it('shares one teardown between overlapping calls', async () => {
        const init = deferred()
        jest.mocked(agentService.buildAgent).mockReturnValue(mockAgent())
        jest.mocked(agentService.initializeAgent).mockReturnValue(init.promise)

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(agentService.initializeAgent).toHaveBeenCalled())

        const first = startTeardown(result.current.teardownAgent)
        const second = startTeardown(result.current.teardownAgent)
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0))
        })
        expect(first.outcome.settled).toBe(false)
        expect(second.outcome.settled).toBe(false)

        await act(async () => {
          init.resolve()
          await Promise.all([first.promise, second.promise])
        })

        expect(first.outcome.value).toBe(second.outcome.value)
        expect(agentService.shutdownAgent).toHaveBeenCalledTimes(1)
      })

      it('closes the in-flight agent itself when start-up is stuck on the mediator pickup', async () => {
        const inFlightAgent = mockAgent()
        let failPickup: (reason: Error) => void = () => undefined
        inFlightAgent.didcomm.mediationRecipient.initiateMessagePickup.mockReturnValue(
          new Promise<void>((_resolve, reject) => {
            failPickup = reject
          })
        )
        jest.mocked(agentService.buildAgent).mockReturnValue(inFlightAgent)
        // Closing the agent tears down its transports, which fails the stalled pickup
        jest.mocked(agentService.shutdownAgent).mockImplementation(async () => failPickup(new Error('socket closed')))

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(inFlightAgent.didcomm.mediationRecipient.initiateMessagePickup).toHaveBeenCalled())

        await act(async () => {
          await expect(result.current.teardownAgent()).resolves.toBe(false)
        })

        expect(agentService.shutdownAgent).toHaveBeenCalledWith(inFlightAgent, logger, noWarmCacheDrain)
        expect(agentService.deleteWalletStore).not.toHaveBeenCalled()
        expect(Bifold.createLinkSecretIfRequired).not.toHaveBeenCalled()
        expect(result.current.status).toBe('idle')
        expect(result.current.agent).toBeNull()
      })

      it('holds the shutdown and delete until a pending push activation settles', async () => {
        const { activate } = jest.requireMock('@/utils/PushNotificationsHelper')
        const activation = deferred()
        activate.mockReturnValueOnce(activation.promise)
        jest.mocked(Bifold.useStore).mockReturnValue(
          mockedStore({
            preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: true },
          }) as never
        )
        const agent1 = mockAgent()
        jest.mocked(agentService.buildAgent).mockReturnValue(agent1)

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(activate).toHaveBeenCalledWith(agent1, expect.any(AbortSignal))
        const signal: AbortSignal = activate.mock.calls[0][1]
        expect(signal.aborted).toBe(false)

        const { outcome, promise } = startTeardown(result.current.teardownAgent)
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0))
        })
        expect(outcome.settled).toBe(false)
        expect(signal.aborted).toBe(true)
        expect(agentService.shutdownAgent).not.toHaveBeenCalled()
        expect(agentService.deleteWalletStore).not.toHaveBeenCalled()

        await act(async () => {
          activation.resolve()
          await promise
        })

        expect(outcome.value).toBe(true)
        expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
        expect(agentService.deleteWalletStore).toHaveBeenCalledWith(agent1)
      })

      it('goes ahead once a push activation has stalled past the drain limit', async () => {
        jest.useFakeTimers()
        try {
          const { activate } = jest.requireMock('@/utils/PushNotificationsHelper')
          activate.mockReturnValueOnce(new Promise<void>(() => undefined))
          jest.mocked(Bifold.useStore).mockReturnValue(
            mockedStore({
              preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: true },
            }) as never
          )

          const { result } = renderHook(() => useAgentSetupViewModel())
          await waitFor(() => expect(result.current.status).toBe('ready'))

          const { promise } = startTeardown(result.current.teardownAgent)
          await act(async () => {
            await jest.advanceTimersByTimeAsync(5000)
            await promise
          })

          expect(agentService.deleteWalletStore).toHaveBeenCalledTimes(1)
        } finally {
          jest.useRealTimers()
        }
      })

      it('lets a later start-up run after the teardown', async () => {
        const init = deferred()
        jest.mocked(agentService.initializeAgent).mockReturnValueOnce(init.promise)

        const { result } = renderHook(() => useAgentSetupViewModel())
        await waitFor(() => expect(agentService.initializeAgent).toHaveBeenCalled())

        const { promise } = startTeardown(result.current.teardownAgent)
        await act(async () => {
          init.resolve()
          await promise
        })
        expect(agentService.purgeWalletStore).not.toHaveBeenCalled()

        // resetWallet ignores requests while an init is flagged in flight, so it
        // reaching the purge shows the teardown cleared that flag.
        await act(async () => {
          await result.current.resetWallet()
        })
        expect(agentService.purgeWalletStore).toHaveBeenCalledTimes(1)

        await waitFor(() => expect(result.current.status).toBe('ready'))
        expect(result.current.agent).not.toBeNull()
      })
    })
  })

  it('shuts down agent when didAuthenticate flips to false', async () => {
    const store: Record<string, unknown> = {
      authentication: { didAuthenticate: true },
      bcscSecure: { walletKey: 'wallet-key-hash' },
      preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: false },
      developer: { enableProxy: false },
      migration: { didMigrateToAskar: true },
    }
    jest.mocked(Bifold.useStore).mockImplementation(() => [store as never, jest.fn()])

    const { result, rerender } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    // Flip to unauthenticated
    ;(store.authentication as Record<string, unknown>).didAuthenticate = false
    rerender({})

    await waitFor(() => expect(result.current.status).toBe('idle'))
    expect(agentService.shutdownAgent).toHaveBeenCalled()
    expect(result.current.agent).toBeNull()
  })

  it('shuts down the agent when the provider unmounts (the real sign-out path)', async () => {
    // Regression test: sign-out unmounts BCSCAgentProvider (RootStack swaps in
    // AuthStack) rather than re-rendering this hook with didAuthenticate=false.
    // Previously nothing shut the agent down on unmount, so it lingered as a
    // zombie holding the wallet + mediator socket and the next sign-in's agent
    // collided with it — issuance hung until the app was force-restarted.
    const builtAgent = mockAgent()
    jest.mocked(agentService.buildAgent).mockReturnValue(builtAgent)

    const { result, unmount } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('ready'))

    unmount()

    // The close is queued synchronously on unmount, so the next sign-in's open lands behind it
    expect(agentService.shutdownAgent).toHaveBeenCalledWith(builtAgent, logger, warmCacheDrain)
  })

  it('does not call shutdown on unmount when no agent was ever built', async () => {
    jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ bcscSecure: { walletKey: undefined } }) as never)

    const { result, unmount } = renderHook(() => useAgentSetupViewModel())
    await waitFor(() => expect(result.current.status).toBe('error'))

    unmount()

    expect(agentService.shutdownAgent).not.toHaveBeenCalled()
  })

  describe('warmCache cancellation', () => {
    const signalPassedToWarmCache = () => jest.mocked(agentService.warmCache).mock.calls[0][5] as AbortSignal
    const drainPassedToShutdown = () =>
      jest.mocked(agentService.shutdownAgent).mock.calls[0][2] as () => Promise<unknown>

    it('passes a live abort signal to warmCache and leaves it alone once the agent is ready', async () => {
      const { result } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      expect(signalPassedToWarmCache().aborted).toBe(false)
    })

    it('aborts the warm-up signal when the provider unmounts', async () => {
      const { result, unmount } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      unmount()

      await waitFor(() => expect(signalPassedToWarmCache().aborted).toBe(true))
    })

    it('aborts the warm-up signal when didAuthenticate flips to false', async () => {
      const store: Record<string, unknown> = {
        authentication: { didAuthenticate: true },
        bcscSecure: { walletKey: 'wallet-key-hash' },
        preferences: { selectedMediator: 'https://m', walletName: 'BC Wallet', usePushNotifications: false },
        developer: { enableProxy: false },
        migration: { didMigrateToAskar: true },
      }
      jest.mocked(Bifold.useStore).mockImplementation(() => [store as never, jest.fn()])

      const { result, rerender } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))
      ;(store.authentication as Record<string, unknown>).didAuthenticate = false
      rerender({})

      await waitFor(() => expect(signalPassedToWarmCache().aborted).toBe(true))
      expect(agentService.shutdownAgent).toHaveBeenCalled()
    })

    it('queues the close straight away and hands it a drain that waits for the in-flight warm-up', async () => {
      let settleWarmCache!: () => void
      jest.mocked(agentService.warmCache).mockReturnValue(
        new Promise<void>((resolve) => {
          settleWarmCache = resolve
        })
      )
      const builtAgent = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(builtAgent)

      const { result, unmount } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      // Fake timers keep the drain's 5s cap from outliving the test
      jest.useFakeTimers()
      try {
        unmount()

        // The signal is aborted and the close is already in line, with nothing awaited
        expect(signalPassedToWarmCache().aborted).toBe(true)
        expect(agentService.shutdownAgent).toHaveBeenCalledWith(builtAgent, logger, warmCacheDrain)

        // The drain it carries keeps the wallet open while the lookup is still in flight
        const drained = jest.fn()
        const drain = drainPassedToShutdown()().then(drained)
        await jest.advanceTimersByTimeAsync(4999)
        expect(drained).not.toHaveBeenCalled()

        settleWarmCache()
        await drain
        expect(drained).toHaveBeenCalled()
      } finally {
        jest.useRealTimers()
      }
    })

    it('lets the close go ahead after 5s when the warm-up never settles', async () => {
      jest.mocked(agentService.warmCache).mockReturnValue(new Promise<void>(() => {}))
      const builtAgent = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(builtAgent)

      const { result, unmount } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(result.current.status).toBe('ready'))

      jest.useFakeTimers()
      try {
        unmount()
        const drained = jest.fn()
        void drainPassedToShutdown()().then(drained)

        await jest.advanceTimersByTimeAsync(4999)
        expect(drained).not.toHaveBeenCalled()

        await jest.advanceTimersByTimeAsync(1)
        expect(drained).toHaveBeenCalled()
      } finally {
        jest.useRealTimers()
      }
    })

    it('queues the old close before a rebuild opens the wallet when re-enabled mid-drain', async () => {
      // Regression test: the close used to be queued only once the warm-up had drained
      // (up to 5s), so a quick disable → enable let the rebuilt agent's open into the
      // wallet queue first and two handles ended up open on the same Askar wallet.
      jest.mocked(agentService.warmCache).mockReturnValue(new Promise<void>(() => {}))
      const agent1 = mockAgent()
      const agent2 = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValueOnce(agent1).mockReturnValueOnce(agent2)

      const { result, rerender } = renderHook(
        ({ enabled }: { enabled: boolean }) => useAgentSetupViewModel({ enabled }),
        {
          initialProps: { enabled: true },
        }
      )
      await waitFor(() => expect(result.current.status).toBe('ready'))

      rerender({ enabled: false })
      rerender({ enabled: true })
      await waitFor(() => expect(agentService.initializeAgent).toHaveBeenCalledWith(agent2))

      expect(agentService.shutdownAgent).toHaveBeenCalledWith(agent1, logger, warmCacheDrain)
      const closeQueued = jest.mocked(agentService.shutdownAgent).mock.invocationCallOrder[0]
      const reopenQueued = jest.mocked(agentService.initializeAgent).mock.invocationCallOrder[1]
      expect(closeQueued).toBeLessThan(reopenQueued)
    })

    it('aborts the warm-up when the agent is cancelled before it is ready', async () => {
      const builtAgent = mockAgent()
      // Cancel mid-init: the unmount lands while the pickup request is still pending
      let finishPickup!: () => void
      builtAgent.didcomm.mediationRecipient.initiateMessagePickup.mockReturnValue(
        new Promise<void>((resolve) => {
          finishPickup = resolve
        })
      )
      jest.mocked(agentService.buildAgent).mockReturnValue(builtAgent)

      const { unmount } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect(builtAgent.didcomm.mediationRecipient.initiateMessagePickup).toHaveBeenCalled())

      unmount()
      finishPickup()

      await waitFor(() => expect(agentService.shutdownAgent).toHaveBeenCalledWith(builtAgent, logger, noWarmCacheDrain))
      expect(agentService.warmCache).not.toHaveBeenCalled()
    })

    it('aborts the started warm-up and shuts the agent down when cancelled mid-init', async () => {
      let finishLinkSecret!: () => void
      jest.mocked(Bifold.createLinkSecretIfRequired).mockReturnValue(
        new Promise<void>((resolve) => {
          finishLinkSecret = resolve
        }) as never
      )
      const builtAgent = mockAgent()
      jest.mocked(agentService.buildAgent).mockReturnValue(builtAgent)

      const { unmount } = renderHook(() => useAgentSetupViewModel())
      // The warm-up starts before the link secret step, so it is already running here
      await waitFor(() => expect(Bifold.createLinkSecretIfRequired).toHaveBeenCalled())
      expect(agentService.warmCache).toHaveBeenCalledTimes(1)

      unmount()
      finishLinkSecret()

      await waitFor(() => expect(agentService.shutdownAgent).toHaveBeenCalledWith(builtAgent, logger, warmCacheDrain))
      expect(signalPassedToWarmCache().aborted).toBe(true)
    })

    it('logs and keeps the agent ready when the warm-up rejects', async () => {
      const failure = new Error('ledger unreachable')
      jest.mocked(agentService.warmCache).mockRejectedValue(failure)

      const { result } = renderHook(() => useAgentSetupViewModel())

      await waitFor(() => expect(result.current.status).toBe('ready'))
      await waitFor(() =>
        expect(logger.error).toHaveBeenCalledWith('[Agent] Cache warm-up failed (continuing)', failure)
      )
    })
  })

  describe('attestation toggle', () => {
    const developerWith = (enableAttestation: boolean) => ({ enableProxy: false, enableAttestation })

    beforeEach(() => {
      // The monitor is shared between tests and clearAllMocks does not reset
      // plain properties, so a stale value would make these pass spuriously.
      delete (attestationMonitor as { enabled?: boolean }).enabled
    })

    it('applies the stored attestation preference to the monitor', async () => {
      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ developer: developerWith(true) }) as never)

      renderHook(() => useAgentSetupViewModel())

      await waitFor(() => expect((attestationMonitor as { enabled?: boolean }).enabled).toBe(true))
    })

    it('applies a change to the preference without rebuilding the agent', async () => {
      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ developer: developerWith(true) }) as never)
      const { rerender } = renderHook(() => useAgentSetupViewModel())
      await waitFor(() => expect((attestationMonitor as { enabled?: boolean }).enabled).toBe(true))
      const buildsBefore = jest.mocked(agentService.buildAgent).mock.calls.length

      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ developer: developerWith(false) }) as never)
      await act(async () => {
        rerender({})
      })

      expect((attestationMonitor as { enabled?: boolean }).enabled).toBe(false)
      expect(jest.mocked(agentService.buildAgent).mock.calls).toHaveLength(buildsBefore)
    })

    it('is a no-op when no attestation monitor is registered', async () => {
      jest
        .mocked(Bifold.useServices)
        .mockReturnValue([logger, undefined, undefined, [], [], ocaBundleResolver] as never)
      jest.mocked(Bifold.useStore).mockReturnValue(mockedStore({ developer: developerWith(true) }) as never)

      const { result } = renderHook(() => useAgentSetupViewModel())

      await waitFor(() => expect(result.current.status).toBe('ready'))
    })
  })
})
