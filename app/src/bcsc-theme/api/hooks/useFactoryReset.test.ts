import { useFactoryReset } from '@/bcsc-theme/api/hooks/useFactoryReset'
import { useBCSCAgentSafe } from '@/bcsc-theme/features/agent/BCSCAgentProvider'
import { purgeWalletStore } from '@/bcsc-theme/features/agent/services/agent-service'
import { clearPinAttempts } from '@/bcsc-theme/features/auth/services/pin-lockout-service'
import { clearRejectedTransferCodes } from '@/bcsc-theme/features/qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy'
import { useBCSCApiClientState } from '@/bcsc-theme/hooks/useBCSCApiClient'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { discardInFlightVerificationRequests } from '@/bcsc-theme/hooks/useVideoPrompts'
import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { BCDispatchAction } from '@/store'
import * as Bifold from '@bifold/core'
import { DispatchAction } from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import * as BcscCore from 'react-native-bcsc-core'
import useRegistrationApi from './useRegistrationApi'

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')

// Other suites opt into __mocks__/useFactoryReset.tsx; this one tests the real
// implementation, so opt back out.
jest.unmock('@/bcsc-theme/api/hooks/useFactoryReset')

jest.mock('@bifold/core')
jest.mock('@/bcsc-theme/hooks/useSecureActions')
jest.mock('@/bcsc-theme/state/preferences/usePreferences')
jest.mock('@/bcsc-theme/hooks/useVideoPrompts', () => ({
  discardInFlightVerificationRequests: jest.fn(),
}))
jest.mock('./useRegistrationApi')
jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgentSafe: jest.fn(),
}))
// Factory mock (not automock) so the agent-service module's heavy transitive deps
// (Credo, indy-vdr-shared, etc.) are never loaded by this hook test. Only
// purgeWalletStore is called directly by useFactoryReset now — the live-agent
// shutdown/delete path is delegated to agentCtx.teardownAgent (mocked separately).
jest.mock('@/bcsc-theme/features/agent/services/agent-service', () => ({
  purgeWalletStore: jest.fn().mockResolvedValue(undefined),
}))
jest.mock('@/bcsc-theme/features/auth/services/pin-lockout-service', () => ({
  clearPinAttempts: jest.fn(),
}))
jest.mock('@/bcsc-theme/features/qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy', () => ({
  clearRejectedTransferCodes: jest.fn(),
}))
jest.mock('react-native-config', () => ({ Config: { INDY_VDR_PROXY_URL: '' } }))

type MockLogger = { info: jest.Mock; warn: jest.Mock; error: jest.Mock }

type FactoryResetSetup = {
  account?: any
  /** The registration access token storage holds for the account; null for none */
  storedRegistrationToken?: string | null
  store?: any
  client?: any
  deleteRegistration?: jest.Mock
  dispatch?: jest.Mock
  clearSecureState?: jest.Mock
  deleteSecureData?: jest.Mock
}

const setupFactoryReset = (overrides: FactoryResetSetup = {}) => {
  const logger: MockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const {
    account = { clientID: 'test-client-id', issuer: 'https://idsit.gov.bc.ca/device/' },
    storedRegistrationToken = 'token',
    // The token in app state is deliberately not the stored one: the reset must use what storage holds
    store = { bcscSecure: { registrationAccessToken: 'state-token', additionalEvidenceData: [] } },
    client = { clearTokens: jest.fn() },
    deleteRegistration = jest.fn().mockResolvedValue({ success: true }),
    dispatch = jest.fn(),
    clearSecureState = jest.fn(),
    deleteSecureData = jest.fn().mockResolvedValue(undefined),
  } = overrides

  const bcscCore = jest.mocked(BcscCore)
  const bifold = jest.mocked(Bifold)

  jest.mocked(useBCSCApiClientState).mockReturnValue({ client, isClientReady: true } as any)
  jest.mocked(useRegistrationApi).mockReturnValue({ deleteRegistration, register: jest.fn() } as any)
  jest.mocked(useSecureActions).mockReturnValue({ clearSecureState, deleteSecureData } as any)
  jest
    .mocked(usePreferences)
    .mockReturnValue({ selectedMediator: 'https://mediator.example', walletLabel: 'BC Wallet' } as any)
  bcscCore.getAccount.mockResolvedValue(account)
  bcscCore.getToken.mockResolvedValue(storedRegistrationToken ? ({ token: storedRegistrationToken } as any) : null)
  bcscCore.removeAccount.mockResolvedValue(undefined)
  // Reset runs while unlocked; a fixture that brings its own authentication keeps it
  bifold.useStore.mockReturnValue([
    { authentication: { didAuthenticate: true }, developer: { enableProxy: false, remoteDebugging: {} }, ...store },
    dispatch,
  ])
  bifold.useServices.mockReturnValue([logger] as any)

  return { bcscCore, logger, deleteRegistration, dispatch, clearSecureState, deleteSecureData }
}

const walletPurgeStore = {
  bcscSecure: { registrationAccessToken: 'token', additionalEvidenceData: [], walletKey: 'stale-wallet-key' },
}

describe('useFactoryReset', () => {
  beforeEach(() => {
    jest.resetAllMocks()
    jest.mocked(useBCSCAgentSafe).mockReturnValue(null)
  })

  it('should factory reset the device when successful', async () => {
    const { bcscCore, deleteRegistration, dispatch, clearSecureState, deleteSecureData } = setupFactoryReset()

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      if (!result.success) {
        throw new Error(`Factory reset failed: ${result.error?.message}`)
      }
      expect(result.success).toBe(true)
    })

    expect(bcscCore.getAccount).toHaveBeenCalledWith()
    expect(deleteRegistration).toHaveBeenCalledWith('token', 'test-client-id')
    expect(deleteSecureData).toHaveBeenCalledWith()
    expect(bcscCore.removeAccount).toHaveBeenCalledWith()
    expect(bcscCore.clearAllKeychainData).toHaveBeenCalledWith()
    expect(clearSecureState).toHaveBeenCalledWith()
    expect(dispatch.mock.calls[0]).toStrictEqual([{ type: BCDispatchAction.CLEAR_BCSC, payload: undefined }])
    expect(dispatch.mock.calls[1]).toStrictEqual([{ type: DispatchAction.DID_AUTHENTICATE, payload: [false] }])
    expect(purgeWalletStore).not.toHaveBeenCalled()
  })

  it('discards in-flight verification requests before removing anything, so a late response saves nothing', async () => {
    const { bcscCore, deleteRegistration } = setupFactoryReset()

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      await hook.result.current()
    })

    expect(discardInFlightVerificationRequests).toHaveBeenCalledTimes(1)
    const discardedAt = jest.mocked(discardInFlightVerificationRequests).mock.invocationCallOrder[0]
    expect(discardedAt).toBeLessThan(deleteRegistration.mock.invocationCallOrder[0])
    expect(discardedAt).toBeLessThan(bcscCore.removeAccount.mock.invocationCallOrder[0])
  })

  it('forgets the wrong PIN attempts once the account is removed, before the state is cleared', async () => {
    const { bcscCore, logger, dispatch } = setupFactoryReset()

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      await hook.result.current()
    })

    const clearedAt = jest.mocked(clearPinAttempts).mock.invocationCallOrder[0]

    expect(clearPinAttempts).toHaveBeenCalledTimes(1)
    expect(clearPinAttempts).toHaveBeenCalledWith(logger)
    expect(bcscCore.removeAccount.mock.invocationCallOrder[0]).toBeLessThan(clearedAt)
    expect(clearedAt).toBeLessThan(dispatch.mock.invocationCallOrder[0])
  })

  it('forgets the rejected transfer codes with the account', async () => {
    const { bcscCore } = setupFactoryReset()

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      await hook.result.current()
    })

    expect(clearRejectedTransferCodes).toHaveBeenCalledTimes(1)
    expect(bcscCore.removeAccount.mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(clearRejectedTransferCodes).mock.invocationCallOrder[0]
    )
  })

  it('reads the registration from storage, so it works before secure state has been hydrated', async () => {
    const { bcscCore, deleteRegistration } = setupFactoryReset({
      storedRegistrationToken: 'native-token',
      store: { bcscSecure: { registrationAccessToken: undefined, additionalEvidenceData: [] } },
    })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(bcscCore.getToken).toHaveBeenCalledWith(BcscCore.TokenType.Registration)
    expect(deleteRegistration).toHaveBeenCalledWith('native-token', 'test-client-id')
  })

  it.each([
    ['no client ID', { issuer: 'https://idsit.gov.bc.ca/device/' }, 'token'],
    ['no registration token', { clientID: 'test-client-id', issuer: 'https://idsit.gov.bc.ca/device/' }, null],
  ])('skips the server delete but still removes the account when the device holds %s', async (...args) => {
    const [, account, storedRegistrationToken] = args
    const { bcscCore, logger, deleteRegistration, deleteSecureData } = setupFactoryReset({
      account,
      storedRegistrationToken,
    })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(deleteRegistration).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith(
      'FactoryReset: No registration found on the device, skipping IAS account deletion'
    )
    expect(deleteSecureData).toHaveBeenCalledWith()
    expect(bcscCore.removeAccount).toHaveBeenCalledWith()
  })

  it('awaits agentCtx.teardownAgent before clearing state when a live agent exists', async () => {
    // A manually-resolved deferred promise, rather than a callOrder array pushed to
    // from inside async mock bodies. Timing-based approaches (an internal `await
    // Promise.resolve()`, or even a macrotask `await new Promise(setTimeout)`) are
    // unreliable here: whether or not the call site actually awaits
    // agentCtx.teardownAgent(), the rest of the reset's own await chain
    // (removeAccountArtifacts -> getAccount/deleteRegistration/deleteSecureData/
    // removeAccount) gives a fire-and-forget call's continuation plenty of scheduler
    // turns to resolve before assertion time anyway — so a timing-only test can't
    // distinguish "awaited" from "dropped await". Holding teardownAgent open until we
    // explicitly resolve it, and asserting nothing past it has run in the meantime,
    // proves the call site actually blocks on it regardless of scheduling.
    let resolveTeardown: (deleted: boolean) => void = () => undefined
    const teardownPromise = new Promise<boolean>((resolve) => {
      resolveTeardown = resolve
    })
    const teardownAgentMock = jest.fn().mockReturnValue(teardownPromise)

    const agent = { id: 'agent' } as any
    jest.mocked(useBCSCAgentSafe).mockReturnValue({
      agent,
      loading: false,
      error: null,
      retry: jest.fn(),
      resetWallet: jest.fn(),
      teardownAgent: teardownAgentMock,
      waitForAgent: jest.fn().mockResolvedValue(agent),
    })

    const { bcscCore, clearSecureState } = setupFactoryReset()

    const hook = renderHook(() => useFactoryReset())

    let resultPromise!: ReturnType<typeof hook.result.current>
    act(() => {
      resultPromise = hook.result.current()
    })

    // Flush several microtask turns without resolving teardownPromise. If the call site
    // dropped its `await`, execution falls through to removeAccountArtifacts (and on to
    // clearSecureState) regardless of whether teardownAgent has settled — getAccount
    // would already have been called by now.
    await act(async () => {
      for (let i = 0; i < 5; i++) {
        await Promise.resolve()
      }
    })

    expect(bcscCore.getAccount).not.toHaveBeenCalled()
    expect(clearSecureState).not.toHaveBeenCalled()

    resolveTeardown(true)

    const result = await act(async () => resultPromise)

    expect(result.success).toBe(true)
    expect(teardownAgentMock).toHaveBeenCalledTimes(1)
    expect(bcscCore.getAccount).toHaveBeenCalled()
    expect(clearSecureState).toHaveBeenCalled()
  })

  it('purges the store only after teardown of a starting agent finishes, and before the account is touched', async () => {
    // A starting agent is not shared yet (`agent` is null): the purge must wait for its
    // teardown, and nothing that clears the wallet key may run before the purge.
    let resolveTeardown: (deleted: boolean) => void = () => undefined
    const teardownAgent = jest.fn().mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveTeardown = resolve
      })
    )
    let releasePurge: () => void = () => undefined
    jest.mocked(purgeWalletStore).mockReturnValue(
      new Promise<void>((resolve) => {
        releasePurge = resolve
      })
    )
    jest.mocked(useBCSCAgentSafe).mockReturnValue({
      agent: null,
      loading: true,
      error: null,
      retry: jest.fn(),
      resetWallet: jest.fn(),
      teardownAgent,
      waitForAgent: jest.fn().mockResolvedValue(null),
    })

    const { bcscCore } = setupFactoryReset({ store: walletPurgeStore })
    const hook = renderHook(() => useFactoryReset())

    let resultPromise!: ReturnType<typeof hook.result.current>
    act(() => {
      resultPromise = hook.result.current()
    })
    const flush = () =>
      act(async () => {
        for (let i = 0; i < 5; i++) {
          await Promise.resolve()
        }
      })

    await flush()
    expect(teardownAgent).toHaveBeenCalledTimes(1)
    expect(purgeWalletStore).not.toHaveBeenCalled()
    expect(bcscCore.getAccount).not.toHaveBeenCalled()

    resolveTeardown(false)
    await flush()
    expect(purgeWalletStore).toHaveBeenCalledTimes(1)
    expect(bcscCore.getAccount).not.toHaveBeenCalled()

    releasePurge()
    const result = await act(async () => resultPromise)
    expect(result.success).toBe(true)
    expect(bcscCore.getAccount).toHaveBeenCalled()
  })

  it('does not purge when teardown already deleted the store', async () => {
    jest.mocked(useBCSCAgentSafe).mockReturnValue({
      agent: { id: 'agent' } as any,
      loading: false,
      error: null,
      retry: jest.fn(),
      resetWallet: jest.fn(),
      teardownAgent: jest.fn().mockResolvedValue(true),
      waitForAgent: jest.fn(),
    })

    setupFactoryReset({ store: walletPurgeStore })
    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(purgeWalletStore).not.toHaveBeenCalled()
  })

  it('dispatches CLEAR_BCSC, then clearSecureState, then DID_AUTHENTICATE(false)', async () => {
    const callOrder: string[] = []
    const clearSecureState = jest.fn(() => {
      callOrder.push('clearSecureState')
    })
    const dispatch = jest.fn((action: any) => {
      if (action.type === BCDispatchAction.CLEAR_BCSC) {
        callOrder.push('CLEAR_BCSC')
      }
      if (action.type === DispatchAction.DID_AUTHENTICATE) {
        callOrder.push('DID_AUTHENTICATE')
      }
    })

    setupFactoryReset({ clearSecureState, dispatch })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    // hasAccount (CLEAR_BCSC) must flip false before bcscSecure clears, so RootStack
    // short-circuits to OnboardingStack before it ever derives showVerifyStack —
    // this is what prevents the transient MainStack mount described in #4336.
    expect(callOrder).toStrictEqual(['CLEAR_BCSC', 'clearSecureState', 'DID_AUTHENTICATE'])
  })

  it('purges an orphaned wallet store when no live agent is held but a wallet key exists', async () => {
    // Repro: reset wallet, then remove the account before the agent finishes
    // re-initializing. The provider's `agent` is transiently null, but the
    // interrupted init may have written an on-disk store keyed with the wallet
    // key that account removal is about to make underivable. Factory reset must
    // delete it via the throwaway-agent path or it orphans the store forever.
    const { bcscCore } = setupFactoryReset({ store: walletPurgeStore })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    // Deleted via a throwaway agent keyed with the stale wallet secret, never the
    // (absent) live agent.
    expect(purgeWalletStore).toHaveBeenCalledTimes(1)
    expect(purgeWalletStore).toHaveBeenCalledWith(
      expect.objectContaining({ walletSecret: expect.objectContaining({ key: 'stale-wallet-key' }) })
    )
    expect(bcscCore.removeAccount).toHaveBeenCalledWith()
  })

  it('does not fail the reset if the orphaned-store purge throws', async () => {
    jest.mocked(purgeWalletStore).mockRejectedValue(new Error('build boom'))

    const { logger } = setupFactoryReset({ store: walletPurgeStore })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('orphaned wallet store purge failed'),
      expect.objectContaining({ error: expect.any(Error) })
    )
  })

  it.todo('should factory reset with custom state when provided')

  it('should not warn or delete the registration when the account is null', async () => {
    const { bcscCore, logger, deleteRegistration } = setupFactoryReset({
      account: null,
      store: { bcscSecure: { additionalEvidenceData: [] } },
    })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(bcscCore.getAccount).toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith('FactoryReset: No BCSC account found')
    expect(deleteRegistration).not.toHaveBeenCalled()
    // Keychain data can outlive an app reinstall even when no local account file
    // remains, so the wipe must still run in this branch.
    expect(bcscCore.clearAllKeychainData).toHaveBeenCalledWith()
  })

  it('does not fail the reset if clearing Keychain data throws', async () => {
    const { bcscCore, logger } = setupFactoryReset()
    bcscCore.clearAllKeychainData.mockRejectedValue(new Error('keychain boom'))

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to clear Keychain data'),
      expect.objectContaining({ message: 'keychain boom' })
    )
  })

  it('should log a warning if IAS account deletion fails', async () => {
    const { bcscCore, logger } = setupFactoryReset({
      deleteRegistration: jest.fn().mockResolvedValue({ success: false }),
    })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(bcscCore.getAccount).toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('FactoryReset: Failed to delete IAS account from server')
  })

  // Deleting the IAS registration is documented as non-blocking: a throw here must be
  // logged and the rest of the reset must still run.
  it('should warn but still complete the reset when deleting the registration throws', async () => {
    const { logger, clearSecureState } = setupFactoryReset({
      deleteRegistration: jest.fn().mockRejectedValue(new Error('boom')),
    })

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()
      expect(result.success).toBe(true)
    })

    expect(logger.warn).toHaveBeenCalledWith(
      'FactoryReset: Error occurred while deleting registration',
      expect.objectContaining({ error: expect.any(Error) })
    )
    expect(clearSecureState).toHaveBeenCalled()
  })

  it('should return an error if local account file deletion fails', async () => {
    const { bcscCore, deleteRegistration } = setupFactoryReset()
    bcscCore.removeAccount.mockRejectedValue(new Error('Failed to remove account'))

    const hook = renderHook(() => useFactoryReset())

    await act(async () => {
      const result = await hook.result.current()

      expect(result).toMatchObject({
        success: false,
        error: { message: expect.stringContaining('Failed to remove account') },
      })
    })

    expect(bcscCore.getAccount).toHaveBeenCalled()
    expect(deleteRegistration).toHaveBeenCalledWith('token', 'test-client-id')
    expect(bcscCore.removeAccount).toHaveBeenCalled()
    // The account and its PIN are still there, so a lock on that PIN must stay
    expect(clearPinAttempts).not.toHaveBeenCalled()
  })
})
