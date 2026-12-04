import { BCSCActivityProvider } from '@/bcsc-theme/contexts/BCSCActivityContext'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, render } from '@testing-library/react-native'
import React, { useEffect, useState } from 'react'
import { AppState, AppStateStatus } from 'react-native'
import { PairingService } from '../pairing/PairingService'
import { FcmServiceProvider } from './FcmServiceContext'
import { FcmViewModel } from './FcmViewModel'
import { FcmService } from './services/fcm-service'
import { useProcessPendingChallenges } from './useProcessPendingChallenges'

const mockLogout = jest.fn()

jest.mock('@/bcsc-theme/hooks/useSecureActions', () => ({
  __esModule: true,
  default: () => ({ logout: mockLogout }),
}))

jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgentSafe: () => ({ agent: null }),
}))

type AppStateHandler = (state: AppStateStatus) => void | Promise<void>

describe('useProcessPendingChallenges', () => {
  const originalAppState = AppState.currentState
  let handlers: Set<AppStateHandler>
  let processPendingChallenges: jest.Mock
  let fcmViewModel: FcmViewModel

  const setAppState = (state: AppStateStatus) => {
    Object.assign(AppState, { currentState: state })
  }

  // Handlers run in registration order, as the OS delivers the one event to every listener
  const fireAppState = async (state: AppStateStatus) => {
    setAppState(state)
    await act(async () => {
      for (const handler of [...handlers]) {
        void handler(state)
      }
    })
  }

  const renderHookHost = (isClientReady: boolean) => {
    const Host = ({ ready }: { ready: boolean }) => {
      useProcessPendingChallenges(ready)
      return null
    }
    const view = render(
      <FcmServiceProvider service={{} as FcmService} viewModel={fcmViewModel}>
        <Host ready={isClientReady} />
      </FcmServiceProvider>
    )
    return {
      ...view,
      setReady: (ready: boolean) =>
        view.rerender(
          <FcmServiceProvider service={{} as FcmService} viewModel={fcmViewModel}>
            <Host ready={ready} />
          </FcmServiceProvider>
        ),
    }
  }

  beforeEach(() => {
    handlers = new Set()
    processPendingChallenges = jest.fn().mockResolvedValue(undefined)
    fcmViewModel = { processPendingChallenges } as unknown as FcmViewModel
    mockLogout.mockReset()
    setAppState('active')
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, handler: AppStateHandler) => {
      handlers.add(handler)
      return { remove: () => handlers.delete(handler) }
    }) as unknown as typeof AppState.addEventListener)
  })

  afterEach(() => {
    jest.restoreAllMocks()
    setAppState(originalAppState)
  })

  it('processes on mount when the client is ready and the app is active', () => {
    renderHookHost(true)

    expect(processPendingChallenges).toHaveBeenCalledTimes(1)
  })

  it('does not process while the client is not ready, then does once it is', () => {
    const { setReady } = renderHookHost(false)
    expect(processPendingChallenges).not.toHaveBeenCalled()

    setReady(true)

    expect(processPendingChallenges).toHaveBeenCalledTimes(1)
  })

  it('does not process on mount when the app is not active', () => {
    setAppState('background')

    renderHookHost(true)

    expect(processPendingChallenges).not.toHaveBeenCalled()
  })

  it('processes again on each return to active, not on leaving it', async () => {
    renderHookHost(true)
    processPendingChallenges.mockClear()

    await fireAppState('inactive')
    await fireAppState('background')
    expect(processPendingChallenges).not.toHaveBeenCalled()

    await fireAppState('active')
    expect(processPendingChallenges).toHaveBeenCalledTimes(1)

    await fireAppState('background')
    await fireAppState('active')
    expect(processPendingChallenges).toHaveBeenCalledTimes(2)
  })

  it('removes its listener on unmount', () => {
    const { unmount } = renderHookHost(true)
    expect(handlers.size).toBe(1)

    unmount()

    expect(handlers.size).toBe(0)
  })

  // The request must wait for sign-in after an auto-lock, not navigate on a stack that is about to unmount
  describe('with the auto-lock decision', () => {
    const NOW = 1_700_000_000_000
    let pairingService: PairingService
    let navigate: jest.Mock
    let armed: boolean

    const Screen = () => {
      useEffect(() => pairingService.onNavigationRequest((event) => navigate(event.params)), [])
      return null
    }

    const Root = () => {
      const [locked, setLocked] = useState(false)
      mockLogout.mockImplementation(() => setLocked(true))
      useProcessPendingChallenges(true)
      return locked ? null : <Screen />
    }

    beforeEach(async () => {
      jest.useFakeTimers().setSystemTime(NOW)
      armed = false
      navigate = jest.fn()
      pairingService = new PairingService({ info: jest.fn(), warn: jest.fn() } as any)
      // Stands in for the flush: the hand-off happens after an await, as a decode would
      processPendingChallenges.mockImplementation(async () => {
        await Promise.resolve()
        if (armed) {
          pairingService.handlePairing({ serviceTitle: 'Service', pairingCode: 'code', source: 'fcm' })
        }
      })

      render(
        <BasicAppContext>
          <BCSCActivityProvider>
            <FcmServiceProvider service={{} as FcmService} viewModel={fcmViewModel}>
              <Root />
            </FcmServiceProvider>
          </BCSCActivityProvider>
        </BasicAppContext>
      )
      await act(async () => {})
      armed = true
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    it('buffers the request for after sign-in when returning past the auto-lock time', async () => {
      await fireAppState('background')
      jest.setSystemTime(NOW + 60 * 60 * 1000)
      await fireAppState('active')

      expect(mockLogout).toHaveBeenCalledTimes(1)
      expect(navigate).not.toHaveBeenCalled()
      expect(pairingService.hasPendingPairing).toBe(true)
    })

    it('navigates when returning within the auto-lock time', async () => {
      await fireAppState('background')
      jest.setSystemTime(NOW + 60 * 1000)
      await fireAppState('active')

      expect(mockLogout).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledTimes(1)
      expect(pairingService.hasPendingPairing).toBe(false)
    })
  })
})
