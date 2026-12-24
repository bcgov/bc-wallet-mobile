import { useBCSCApiClientState } from '@/bcsc-theme/hooks/useBCSCApiClient'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { Mode } from '@/constants'
import { BCDispatchAction, BCState, initialState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import * as environment from '@/utils/environment'
import { AuthProvider, ReducerAction, StoreContext, testIdWithKey, TOKENS, useServices, useStore } from '@bifold/core'
import { RemoteLoggerEventTypes } from '@bifold/remote-logs'
import { BasicAppContext } from '@mocks/helpers/app'
import { useNavigation, useRoute } from '@react-navigation/native'
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native'
import React, { PropsWithChildren, useMemo } from 'react'
import { DeviceEventEmitter } from 'react-native'
import { deleteToken, TokenType } from 'react-native-bcsc-core'
import Developer from './Developer'

jest.mock('react-native-bcsc-core')
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: jest.fn(),
}))

// These tests cover the screen behind the gate, so let the gate through
jest.mock('@/bcsc-theme/components/DevConfirmationGate', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}))

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient', () => ({
  ...jest.requireActual('@/bcsc-theme/hooks/useBCSCApiClient'),
  useBCSCApiClientState: jest.fn(),
}))

const mockUseServices = useServices as jest.Mock
const mockUseBCSCApiClientState = useBCSCApiClientState as jest.Mock
const mockDeleteToken = deleteToken as jest.Mock

const mockLogger = { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn(), trace: jest.fn() }
const mockClearTokens = jest.fn()

describe('Developer Screen', () => {
  beforeEach(() => {
    // The mocked Switch logs "dispatchCommand was called with a ref ..." on every render here.
    // Suppress only that line so genuine React errors from these tests still surface.
    // eslint-disable-next-line no-console -- captured so genuine errors still reach the console
    const passThrough = console.error
    jest.spyOn(console, 'error').mockImplementation((...args) => {
      if (/dispatchCommand was called with a ref/.test(args.map(String).join(' '))) {
        return
      }
      passThrough(...args)
    })
    jest.useFakeTimers()

    jest.mocked(useRoute).mockReturnValue({ params: {} } as never)
    mockUseServices.mockReturnValue([mockLogger])
    mockUseBCSCApiClientState.mockReturnValue({
      client: { clearTokens: mockClearTokens },
      isClientReady: true,
      error: null,
    })
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  // The screen is only reachable with developer mode on
  const developerModeOn = { preferences: { ...initialState.preferences, developerModeEnabled: true } }

  test('screen renders correctly', () => {
    const tree = render(
      <BasicAppContext initialStateOverride={developerModeOn}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  test('turns developer mode off from its switch', () => {
    const { getByLabelText } = render(
      <BasicAppContext initialStateOverride={developerModeOn}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )
    const toggle = getByLabelText('Developer.Toggle')
    expect(toggle.props.accessibilityState.checked).toBe(true)

    fireEvent.press(toggle)

    expect(getByLabelText('Developer.Toggle').props.accessibilityState.checked).toBe(false)
  })

  test('starts the developer mode switch off when the stored preference is off, and turns it on', () => {
    const developerModeOff = { preferences: { ...initialState.preferences, developerModeEnabled: false } }
    const { getByLabelText } = render(
      <BasicAppContext initialStateOverride={developerModeOff}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )
    const toggle = getByLabelText('Developer.Toggle')
    expect(toggle.props.accessibilityState.checked).toBe(false)

    fireEvent.press(toggle)

    expect(getByLabelText('Developer.Toggle').props.accessibilityState.checked).toBe(true)
  })

  test('shows the IAS section with the environment switch in BCSC mode on a non-production bundle', () => {
    jest.spyOn(environment, 'isProductionBundle').mockReturnValue(false)

    const { getByText, getByTestId } = render(
      <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )

    expect(getByText('IAS')).toBeTruthy()
    expect(getByTestId(testIdWithKey('developer.environment'))).toBeTruthy()
  })

  test('hides the IAS section in BCSC mode on the production bundle, since it has no options', () => {
    jest.spyOn(environment, 'isProductionBundle').mockReturnValue(true)

    const { queryByText, queryByTestId } = render(
      <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )

    expect(queryByText('IAS')).toBeNull()
    expect(queryByTestId(testIdWithKey('developer.environment'))).toBeNull()
  })

  test('deleteTokens deletes the refresh and access tokens, clears the api client, and updates state on success', async () => {
    const { getByTestId, getByText } = render(
      <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )

    await act(async () => {
      fireEvent.press(getByTestId(testIdWithKey('DeleteTokens')))
    })

    await waitFor(() => {
      expect(getByText('true')).toBeTruthy()
    })

    expect(mockDeleteToken).toHaveBeenCalledWith(TokenType.Refresh)
    expect(mockDeleteToken).toHaveBeenCalledWith(TokenType.Access)
    // The registration access token is only ever removed together with its client ID, never on its own
    expect(mockDeleteToken).not.toHaveBeenCalledWith(TokenType.Registration)
    expect(mockClearTokens).toHaveBeenCalledTimes(1)
    expect(mockLogger.info).toHaveBeenCalledWith(
      'Developer: Deleted the refresh and access tokens from native storage and cleared in-memory cache'
    )
    expect(mockLogger.error).not.toHaveBeenCalled()
  })

  test('deleteTokens logs an error and does not update state when a deletion fails', async () => {
    const deleteError = new Error('boom')
    mockDeleteToken.mockRejectedValueOnce(deleteError)

    const { getByTestId, queryByText } = render(
      <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
      </BasicAppContext>
    )

    await act(async () => {
      fireEvent.press(getByTestId(testIdWithKey('DeleteTokens')))
    })

    await waitFor(() => {
      expect(mockLogger.error).toHaveBeenCalledWith('Developer: Failed to delete tokens', deleteError)
    })

    expect(mockClearTokens).not.toHaveBeenCalled()
    expect(mockLogger.info).not.toHaveBeenCalled()
    expect(queryByText('true')).toBeNull()
  })

  describe('onboarding answers', () => {
    const renderWithAnswers = () =>
      render(
        <BasicAppContext
          initialStateOverride={{
            mode: Mode.BCSC,
            bcsc: { ...initialState.bcsc, hasSeenOnboardingIntro: true, acceptedTermsOfUseVersion: '8' },
          }}
        >
          <AuthProvider>
            <Developer />
          </AuthProvider>
        </BasicAppContext>
      )

    test('makes the accepted terms out of date, so the next unlock asks again', () => {
      const row = renderWithAnswers().getByTestId(testIdWithKey(TestIds.developer.staleTermsOfUse))
      expect(within(row).getByText(/8/)).toBeTruthy()

      fireEvent.press(row)

      expect(within(row).getByText(/-1/)).toBeTruthy()
    })

    test('marks the intro as not seen, so the next launch shows it again', () => {
      const row = renderWithAnswers().getByTestId(testIdWithKey(TestIds.developer.resetOnboardingIntro))
      expect(within(row).getByText(/true/)).toBeTruthy()

      fireEvent.press(row)

      expect(within(row).getByText(/false/)).toBeTruthy()
    })
  })

  describe('configure mediator', () => {
    const renderInMainStack = () => {
      jest.mocked(useRoute).mockReturnValue({ name: BCSCScreens.MainDeveloper, params: {} } as never)
      return render(
        <BasicAppContext
          initialStateOverride={
            {
              mode: Mode.BCSC,
              preferences: { selectedMediator: 'https://mediator.example/invite?oob=current' },
            } as never
          }
        >
          <AuthProvider>
            <Developer />
          </AuthProvider>
        </BasicAppContext>
      )
    }

    test('opens the mediator picker from the main stack and shows the selected mediator', () => {
      const { getByTestId, getByText } = renderInMainStack()

      expect(getByText('https://mediator.example/invite')).toBeTruthy()
      fireEvent.press(getByTestId(testIdWithKey('ConfigureMediator')))

      expect(useNavigation().navigate).toHaveBeenCalledWith(BCSCScreens.ConfigureMediator)
    })

    test('has no mediator entry outside the main stack', () => {
      const { queryByTestId } = render(
        <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
          <AuthProvider>
            <Developer />
          </AuthProvider>
        </BasicAppContext>
      )

      expect(queryByTestId(testIdWithKey('ConfigureMediator'))).toBeNull()
    })
  })

  test.each([
    ['ledger proxy', TestIds.developer.toggleEnableProxy, 'enableProxy'],
    ['app-to-app person flow', TestIds.developer.toggleEnableAppToAppPersonFlow, 'enableAppToAppPersonFlow'],
  ] as const)('the %s switch shows and saves each change', async (_name, testID, field) => {
    let latest: BCState | undefined
    const ReadStore = () => {
      const [state] = useStore<BCState>()
      latest = state
      return null
    }
    const { getByTestId } = render(
      <BasicAppContext initialStateOverride={{ mode: Mode.BCWallet }}>
        <AuthProvider>
          <Developer />
        </AuthProvider>
        <ReadStore />
      </BasicAppContext>
    )
    const toggle = () => getByTestId(testIdWithKey(testID))
    // The row ignores a second press until the first one settles
    const press = () => act(async () => void fireEvent.press(toggle()))

    await press()
    expect(toggle().props.accessibilityState.checked).toBe(true)
    expect(latest?.developer[field]).toBe(true)

    await press()
    expect(toggle().props.accessibilityState.checked).toBe(false)
    expect(latest?.developer[field]).toBe(false)
  })

  describe('remote logging', () => {
    test('turning it on saves the session the logger starts, with its start time', () => {
      const logger = { ...mockLogger, remoteLoggingEnabled: false, sessionId: 0 }
      mockUseServices.mockReturnValue([logger])
      // The real logger creates its session when it hears this event, so the screen must send it before saving
      const loggerListener = DeviceEventEmitter.addListener(RemoteLoggerEventTypes.ENABLE_REMOTE_LOGGING, () => {
        logger.sessionId = 654321
      })
      let latest: BCState | undefined
      const ReadStore = () => {
        const [state] = useStore<BCState>()
        latest = state
        return null
      }

      const { getByTestId } = render(
        <BasicAppContext>
          <AuthProvider>
            <Developer />
          </AuthProvider>
          <ReadStore />
        </BasicAppContext>
      )
      fireEvent.press(getByTestId(testIdWithKey(TestIds.developer.toggleRemoteLogging)))
      fireEvent.press(getByTestId(testIdWithKey(TestIds.developer.remoteLogWarning.agree)))
      fireEvent.press(getByTestId(testIdWithKey(TestIds.developer.remoteLogWarning.turnOn)))
      loggerListener.remove()

      expect(latest?.developer.remoteDebugging).toEqual({ enabledAt: expect.any(Date), sessionId: 654321 })
    })

    test('turning it off dispatches a cleared record with the fields the reducer reads', () => {
      mockUseServices.mockReturnValue([{ ...mockLogger, remoteLoggingEnabled: true, sessionId: 123456 }])
      const dispatched: ReducerAction<unknown>[] = []
      let latest: BCState | undefined

      // Records what the screen dispatches, then hands each action to the real store
      const RecordDispatches = ({ children }: PropsWithChildren) => {
        const [state, dispatch] = useStore<BCState>()
        latest = state
        const value = useMemo<React.ContextType<typeof StoreContext>>(
          () => [
            state,
            (action) => {
              dispatched.push({ ...action, payload: [...(action.payload ?? [])] })
              dispatch(action)
            },
          ],
          [state, dispatch]
        )

        return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
      }

      const { getByTestId } = render(
        <BasicAppContext
          initialStateOverride={
            {
              developer: { remoteDebugging: { enabledAt: new Date('2026-01-01T00:00:00.000Z'), sessionId: 123456 } },
            } as never
          }
        >
          <RecordDispatches>
            <AuthProvider>
              <Developer />
            </AuthProvider>
          </RecordDispatches>
        </BasicAppContext>
      )

      fireEvent.press(getByTestId(testIdWithKey(TestIds.developer.toggleRemoteLogging)))

      expect(dispatched.filter(({ type }) => type === BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE)).toStrictEqual([
        {
          type: BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE,
          payload: [{ enabledAt: undefined, sessionId: undefined }],
        },
      ])
      expect(latest?.developer.remoteDebugging).toStrictEqual({ enabledAt: undefined, sessionId: undefined })
    })
  })

  describe('fetchPersonCredentialTest', () => {
    const mockServiceForToken = (monitor: unknown) => {
      mockUseServices.mockImplementation((tokens: unknown[]) => {
        if (tokens[0] === TOKENS.UTIL_CREDENTIAL_PROVISIONING_MONITOR) {
          return [monitor]
        }
        return [mockLogger]
      })
    }

    const renderDeveloperScreen = () =>
      render(
        <BasicAppContext initialStateOverride={{ mode: Mode.BCSC }}>
          <AuthProvider>
            <Developer />
          </AuthProvider>
        </BasicAppContext>
      )

    test('warns and shows unavailable status when no monitor is registered', async () => {
      mockServiceForToken(undefined)

      const { getByTestId, getByText } = renderDeveloperScreen()

      await act(async () => {
        fireEvent.press(getByTestId(testIdWithKey('FetchPersonCredentialTest')))
      })

      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Developer: No AutoCredentialMonitor registered, cannot trigger test fetch'
      )
      expect(getByText('unavailable — monitor not registered')).toBeTruthy()
    })

    test('warns and shows unavailable status when the registered service has no triggerTestWorkflow function', async () => {
      mockServiceForToken({})

      const { getByTestId, getByText } = renderDeveloperScreen()

      await act(async () => {
        fireEvent.press(getByTestId(testIdWithKey('FetchPersonCredentialTest')))
      })

      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Developer: No AutoCredentialMonitor registered, cannot trigger test fetch'
      )
      expect(getByText('unavailable — monitor not registered')).toBeTruthy()
    })

    test('shows triggering status and does not warn when triggerTestWorkflow starts successfully', async () => {
      const triggerTestWorkflow = jest.fn().mockReturnValue(true)
      mockServiceForToken({ triggerTestWorkflow })

      const { getByTestId, getByText } = renderDeveloperScreen()

      await act(async () => {
        fireEvent.press(getByTestId(testIdWithKey('FetchPersonCredentialTest')))
      })

      expect(triggerTestWorkflow).toHaveBeenCalledTimes(1)
      expect(getByText('triggering...')).toBeTruthy()
      expect(mockLogger.warn).not.toHaveBeenCalled()
    })

    test('shows not-started status when triggerTestWorkflow returns false', async () => {
      const triggerTestWorkflow = jest.fn().mockReturnValue(false)
      mockServiceForToken({ triggerTestWorkflow })

      const { getByTestId, getByText } = renderDeveloperScreen()

      await act(async () => {
        fireEvent.press(getByTestId(testIdWithKey('FetchPersonCredentialTest')))
      })

      expect(triggerTestWorkflow).toHaveBeenCalledTimes(1)
      expect(getByText('not started — already in progress or agent not ready')).toBeTruthy()
    })
  })
})
