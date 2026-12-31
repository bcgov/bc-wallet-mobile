import { UNEXPIRED_JWT } from '@/bcsc-theme/utils/__fixtures__/jwt'
import { BCSCEvent } from '@/bcsc-theme/utils/id-token'
import { BCLocalStorageKeys, BCState, initialState } from '@/store'
import { PersistentStorage, useStore } from '@bifold/core'
import { useNavigation } from '@mocks/@react-navigation/native'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Text } from 'react-native'
import { VerifyPromptScreen } from './VerifyPromptScreen'

const mockUseServerStatus = jest.fn()
jest.mock('@/bcsc-theme/contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))

const mockRestartVerification = jest.fn()
jest.mock('@/bcsc-theme/hooks/useRestartVerification', () => ({
  useRestartVerificationAction: () => mockRestartVerification,
}))

/** Exposes whether the user is in the verify flow so tests can observe useLeaveVerification. */
const InVerifyFlowProbe = () => {
  const [store] = useStore<BCState>()
  return <Text testID="InVerifyFlowProbe">{String(store.bcscSecure.inVerifyFlow)}</Text>
}

describe('VerifyPromptScreen', () => {
  let storeSpy: jest.SpyInstance

  beforeEach(() => {
    jest.clearAllMocks()
    mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: true, isChecking: false, serverStatus: {} })
    storeSpy = jest.spyOn(PersistentStorage, 'storeValueForKey').mockResolvedValue()
  })

  const renderScreen = (props: Partial<React.ComponentProps<typeof VerifyPromptScreen>> = {}) =>
    render(
      <BasicAppContext>
        <VerifyPromptScreen {...props} />
      </BasicAppContext>
    )

  const bcscWrites = () =>
    storeSpy.mock.calls.filter(([key]) => key === BCLocalStorageKeys.BCSC).map(([, value]) => value)

  it('persists verificationSkipped=false, marks verification started and advances when the user chooses to verify now', async () => {
    const onAnswered = jest.fn()
    const onContinue = jest.fn()
    const tree = renderScreen({ onAnswered, onContinue })

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
    })

    expect(onAnswered).toHaveBeenCalledTimes(1)
    expect(onContinue).toHaveBeenCalledTimes(1)
    expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationSkipped: false }))
    expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationStarted: true }))
  })

  it('persists verificationSkipped=true without starting verification when the user skips', async () => {
    const onAnswered = jest.fn()
    const tree = renderScreen({ onAnswered })

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/SkipVerification'))
    })

    expect(onAnswered).toHaveBeenCalledTimes(1)
    expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationSkipped: true }))
    expect(bcscWrites()).not.toContainEqual(expect.objectContaining({ verificationStarted: true }))
  })

  it('leaves the flow when a first-time verifier walks back to the prompt and skips', async () => {
    // Back from the first step replaced onto the prompt: the user is still in the verify flow, which alone
    // keeps VerifyStack mounted, so Skip has to leave it to reach Home
    const tree = render(
      <BasicAppContext
        initialStateOverride={{
          bcsc: { ...initialState.bcsc, verificationSkipped: false, verificationStarted: true },
          bcscSecure: { ...initialState.bcscSecure, inVerifyFlow: true },
        }}
      >
        <VerifyPromptScreen />
        <InVerifyFlowProbe />
      </BasicAppContext>
    )

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/SkipVerification'))
    })

    expect(tree.getByTestId('InVerifyFlowProbe').props.children).toBe('false')
    expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationSkipped: true }))
    // Progress is kept: started stays set, so the Home card (and the next launch) resume the step
    expect(bcscWrites()).not.toContainEqual(expect.objectContaining({ verificationStarted: false }))
  })

  it('hides the skip button when showSkip is false (main-app entry)', () => {
    const tree = renderScreen({ showSkip: false })

    expect(tree.queryByTestId('com.ariesbifold:id/SkipVerification')).toBeNull()
    expect(tree.getByTestId('com.ariesbifold:id/Continue')).toBeTruthy()
  })

  it('marks verification started from the main-app entry without answering the onboarding prompt', async () => {
    const tree = renderScreen({ showSkip: false })

    await act(async () => {
      fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
    })

    // Reached from Home after skipping: entering verification here must not turn a skipper into a
    // first-time verifier
    expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationStarted: true }))
    expect(bcscWrites()).not.toContainEqual(expect.objectContaining({ verificationSkipped: false }))
  })

  describe('for a registration cancelled or expired before setup finished', () => {
    const promptWithInactiveCard = (
      event: BCSCEvent,
      props: Partial<React.ComponentProps<typeof VerifyPromptScreen>> = {}
    ) => (
      <BasicAppContext
        initialStateOverride={{
          bcsc: { ...initialState.bcsc, credentialMetadata: { bcscEvent: event } as never },
          bcscSecure: { ...initialState.bcscSecure, refreshToken: UNEXPIRED_JWT },
        }}
      >
        <VerifyPromptScreen {...props} />
      </BasicAppContext>
    )
    const renderWithInactiveCard = (...args: Parameters<typeof promptWithInactiveCard>) =>
      render(promptWithInactiveCard(...args))

    it.each([BCSCEvent.Cancel, BCSCEvent.Expire])('starts over from the main-app entry (%s)', async (event) => {
      const tree = renderWithInactiveCard(event, { showSkip: false })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })

      // The restart owns re-entering the flow, so the plain start is not also run
      expect(mockRestartVerification).toHaveBeenCalledTimes(1)
      expect(bcscWrites()).not.toContainEqual(expect.objectContaining({ verificationStarted: true }))
    })

    it('answers the prompt and starts over from the verify flow, without sliding to a step of the old one', async () => {
      const onAnswered = jest.fn()
      const onContinue = jest.fn()
      const tree = renderWithInactiveCard(BCSCEvent.Expire, { onAnswered, onContinue })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })

      expect(onAnswered).toHaveBeenCalledTimes(1)
      expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationSkipped: false }))
      expect(mockRestartVerification).toHaveBeenCalledTimes(1)
      expect(onContinue).not.toHaveBeenCalled()
    })

    it('ignores a second press while it is starting over', async () => {
      let finishRestart: () => void = () => undefined
      mockRestartVerification.mockReturnValueOnce(new Promise<void>((resolve) => (finishRestart = resolve)))
      const tree = renderWithInactiveCard(BCSCEvent.Expire, { showSkip: false })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })
      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })
      await act(async () => finishRestart())

      expect(mockRestartVerification).toHaveBeenCalledTimes(1)
    })

    it('starts over once when the press had to wait for the first status', async () => {
      let finishRestart: () => void = () => undefined
      mockRestartVerification.mockReturnValueOnce(new Promise<void>((resolve) => (finishRestart = resolve)))
      mockUseServerStatus.mockReturnValue({
        isAvailable: true,
        hasChecked: false,
        isChecking: true,
        serverStatus: null,
      })
      const tree = renderWithInactiveCard(BCSCEvent.Expire)
      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })
      expect(mockRestartVerification).not.toHaveBeenCalled()

      mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: true, isChecking: false, serverStatus: {} })
      tree.rerender(promptWithInactiveCard(BCSCEvent.Expire))
      expect(mockRestartVerification).toHaveBeenCalledTimes(1)

      // The status re-enables the button while the restart is still running
      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/Continue'))
      })
      await act(async () => finishRestart())

      expect(mockRestartVerification).toHaveBeenCalledTimes(1)
    })
  })

  describe('before the first status arrives', () => {
    const PENDING = { isAvailable: true, hasChecked: false, isChecking: true, serverStatus: null }

    beforeEach(() => {
      mockUseServerStatus.mockReturnValue(PENDING)
    })

    const renderPressed = (testID: string) => {
      const handlers = { onAnswered: jest.fn(), onContinue: jest.fn() }
      const ui = () => (
        <BasicAppContext>
          <VerifyPromptScreen {...handlers} />
        </BasicAppContext>
      )
      const tree = render(ui())
      fireEvent.press(tree.getByTestId(testID))
      const statusArrives = (isAvailable: boolean) => {
        mockUseServerStatus.mockReturnValue({ isAvailable, hasChecked: true, isChecking: false, serverStatus: {} })
        tree.rerender(ui())
      }
      return { tree, statusArrives, ...handlers }
    }

    it('holds Continue on its button, then enters verification once IAS is known to be up', () => {
      const { tree, statusArrives, onAnswered, onContinue } = renderPressed('com.ariesbifold:id/Continue')
      expect(tree.getByTestId('com.ariesbifold:id/Continue')).toBeDisabled()
      expect(onAnswered).not.toHaveBeenCalled()

      statusArrives(true)

      expect(onAnswered).toHaveBeenCalledTimes(1)
      expect(onContinue).toHaveBeenCalledTimes(1)
    })

    it('shows the outage instead of entering verification when IAS turns out to be down', () => {
      const { tree, statusArrives, onAnswered, onContinue } = renderPressed('com.ariesbifold:id/Continue')

      statusArrives(false)

      expect(tree.getByTestId('com.ariesbifold:id/ServiceOutageCheckAgain')).toBeTruthy()
      expect(onAnswered).not.toHaveBeenCalled()
      expect(onContinue).not.toHaveBeenCalled()
    })

    it('lets the user skip at once', () => {
      const { onAnswered } = renderPressed('com.ariesbifold:id/SkipVerification')

      expect(onAnswered).toHaveBeenCalledTimes(1)
    })
  })

  describe('during an IAS outage', () => {
    beforeEach(() => {
      mockUseServerStatus.mockReturnValue({ isAvailable: false, hasChecked: true, isChecking: false, serverStatus: {} })
    })

    // Rendered inline rather than navigated to: on a fresh launch the prompt mounts in the same
    // commit as VerifyStack, and a navigate from a mount effect is dropped by the navigator's init.
    it('renders the ServiceOutage screen in place of the prompt', () => {
      const tree = renderScreen()

      expect(tree.queryByTestId('com.ariesbifold:id/Continue')).toBeNull()
      expect(tree.getByTestId('com.ariesbifold:id/ServiceOutageCheckAgain')).toBeTruthy()
      expect(useNavigation().navigate).not.toHaveBeenCalled()
    })

    it('lets the user skip verification from the outage screen', async () => {
      const onAnswered = jest.fn()
      const tree = renderScreen({ onAnswered })

      await act(async () => {
        fireEvent.press(tree.getByTestId('com.ariesbifold:id/ServiceOutageSkipVerification'))
      })

      expect(onAnswered).toHaveBeenCalledTimes(1)
      expect(bcscWrites()).toContainEqual(expect.objectContaining({ verificationSkipped: true }))
    })

    it('hides skip on the outage screen when showSkip is false (main-app entry)', () => {
      const tree = renderScreen({ showSkip: false })

      expect(tree.queryByTestId('com.ariesbifold:id/ServiceOutageSkipVerification')).toBeNull()
      expect(tree.getByTestId('com.ariesbifold:id/ServiceOutageCheckAgain')).toBeTruthy()
    })

    it('shows the prompt while the first status check is still running, and the outage once it is known', () => {
      mockUseServerStatus.mockReturnValue({
        isAvailable: true,
        hasChecked: false,
        isChecking: true,
        serverStatus: null,
      })
      const tree = renderScreen()
      expect(tree.getByTestId('com.ariesbifold:id/Continue')).toBeTruthy()

      mockUseServerStatus.mockReturnValue({ isAvailable: false, hasChecked: true, isChecking: false, serverStatus: {} })
      tree.rerender(
        <BasicAppContext>
          <VerifyPromptScreen />
        </BasicAppContext>
      )

      expect(tree.queryByTestId('com.ariesbifold:id/Continue')).toBeNull()
      expect(tree.getByTestId('com.ariesbifold:id/ServiceOutageCheckAgain')).toBeTruthy()
    })

    it('stays on the outage screen while "Check again" runs after a failed status check', () => {
      mockUseServerStatus.mockReturnValue({ isAvailable: null, hasChecked: true, isChecking: true, serverStatus: null })

      expect(renderScreen().getByTestId('com.ariesbifold:id/ServiceOutageCheckAgain')).toBeTruthy()
    })
  })
})
