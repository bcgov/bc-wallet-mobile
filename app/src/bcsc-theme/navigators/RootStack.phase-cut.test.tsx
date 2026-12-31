// What a mounted screen sees when the root changes phase. Screens read things a phase change takes
// away as they render (the API client, the account's data), and `useBCSCApiClient` throws without its
// client. They are safe only because the root drops the outgoing stack in the render that changes the
// phase, instead of keeping it up for an animation. These tests pin that.
//
// The root stack, its ViewModel, the store, the reducer and React Navigation are the real ones. Only
// the contents of the phase stacks and the session providers are stand-ins.
import useApi from '@/bcsc-theme/api/hooks/useApi'
import { BCSCApiClientContext, BCSCApiClientContextType } from '@/bcsc-theme/contexts/BCSCApiClientContext'
import { useBCSCAgent } from '@/bcsc-theme/features/agent/BCSCAgentProvider'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { ErrorBoundary } from '@/errors/components/ErrorBoundary'
import { BCDispatchAction, BCState, initialBCSCSecureState, initialState } from '@/store'
import * as environment from '@/utils/environment'
import { DispatchAction, MockLogger, ReducerAction, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { NavigationContainer, useNavigation } from '@react-navigation/native'
import { createStackNavigator } from '@react-navigation/stack'
import { act, render } from '@testing-library/react-native'
import React, { PropsWithChildren, useEffect, useState } from 'react'
import { Text } from 'react-native'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import BCSCRootStack from './RootStack'

// The shared mocks replace React Navigation with stubs; the cut is the real navigator's behaviour
jest.unmock('@react-navigation/native')
jest.unmock('@react-navigation/core')

jest.mock('../api/hooks/useInitializeAccountStatus', () => ({
  useInitializeAccountStatus: () => ({ initializingAccount: false }),
}))
jest.mock('../api/hooks/useThirdPartyKeyboardWarning', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('../contexts/BCSCLoadingContext', () => {
  const { Text: MockText } = jest.requireActual('react-native')
  return {
    LoadingScreen: () => <MockText testID="root-loading">loading</MockText>,
    useLoadingScreen: () => ({ isLoading: false }),
  }
})
// Re-renders only its consumers when the status changes, as the real provider does
let mockServerStatus: object = { isAvailable: true, hasChecked: true }
const mockServerStatusListeners = new Set<() => void>()
jest.mock('../contexts/ServerStatusContext', () => {
  const { useSyncExternalStore } = jest.requireActual('react')
  const subscribe = (listener: () => void) => {
    mockServerStatusListeners.add(listener)
    return () => mockServerStatusListeners.delete(listener)
  }
  return { useServerStatus: () => useSyncExternalStore(subscribe, () => mockServerStatus) }
})
jest.mock('../features/fcm', () => ({ useFcmService: jest.fn(), useProcessPendingChallenges: jest.fn() }))
jest.mock('../hooks/useSystemChecks', () => ({ useSystemChecks: jest.fn(), SystemCheckScope: { STARTUP: 'startup' } }))
jest.mock('../hooks/useSystemModalsOnPhaseStack', () => ({ useSystemModalsOnPhaseStack: jest.fn() }))
jest.mock('../contexts/BCSCActivityContext', () => ({
  BCSCActivityProvider: ({ children }: PropsWithChildren) => children,
}))
// Like the real one, it exposes nothing outside a session, and the hook throws without it
jest.mock('../features/agent/BCSCAgentProvider', () => {
  const { createContext, useContext } = jest.requireActual('react')
  const MockAgentContext = createContext(false)
  return {
    __esModule: true,
    default: ({ enabled, children }: PropsWithChildren<{ enabled: boolean }>) => (
      <MockAgentContext.Provider value={enabled}>{children}</MockAgentContext.Provider>
    ),
    useBCSCAgent: () => {
      if (!useContext(MockAgentContext)) {
        throw new Error('no agent')
      }
    },
  }
})
jest.mock('../contexts/BCSCAccountContext', () => ({
  BCSCAccountProvider: ({ children }: PropsWithChildren) => children,
  useAccount: () => ({ account: null }),
}))
jest.mock('../contexts/SystemCheckSessionContext', () => ({
  SystemCheckSessionProvider: ({ children }: PropsWithChildren) => children,
}))
jest.mock('../features/modal/InvalidEnvironment', () => ({ InvalidEnvironment: () => null }))
jest.mock('./AuthStack', () => {
  const { Text: MockText } = jest.requireActual('react-native')
  return { __esModule: true, default: () => <MockText testID="auth-stack">auth</MockText> }
})
jest.mock('./MainStack', () => {
  const { Text: MockText } = jest.requireActual('react-native')
  return { __esModule: true, default: () => <MockText testID="main-stack">main</MockText> }
})
jest.mock('./OnboardingStack', () => {
  const { Text: MockText } = jest.requireActual('react-native')
  return { __esModule: true, default: () => <MockText testID="onboarding-stack">onboarding</MockText> }
})
// The verify stack's content is the stack of probes defined below
let mockVerifyStack: React.ComponentType = () => null
jest.mock('./VerifyStack', () => ({
  __esModule: true,
  default: () => {
    const Impl = mockVerifyStack
    return <Impl />
  },
}))

const prompts = [
  { id: 1, prompt: 'Say your name' },
  { id: 2, prompt: 'Show your face' },
]

// How many prompts the probe saw on each render it got, and how often it rendered with an API client
const promptRenders: number[] = []
let apiProbeRenders = 0
let pushTopScreen = false

// A screen that cannot render without what its phase gives it: it throws on a render without the
// account's data (the prompts stand for it), and calls the real `useApi()`, which throws without a client
const Probe: React.FC = () => {
  const { prompts: current } = useVerificationMedia()
  const navigation = useNavigation<{ navigate: (name: string) => void }>()
  promptRenders.push(current?.length ?? 0)

  useEffect(() => {
    if (pushTopScreen) {
      navigation.navigate('Top')
    }
  }, [navigation])

  if (!current?.length) {
    throw new Error('PROBE: rendered with no prompts')
  }

  useApi()
  apiProbeRenders += 1

  return <Text testID="probe">probe</Text>
}

// A screen that needs the session's agent, which a required update takes away and the store does not show
let agentProbeRenders = 0
const AgentProbe: React.FC = () => {
  agentProbeRenders += 1
  useBCSCAgent()

  return <Text testID="agent-probe">agent probe</Text>
}

const TopScreen: React.FC = () => <Text testID="top-screen">top</Text>

const Probes = createStackNavigator()
const ProbeStack: React.FC = () => (
  <Probes.Navigator screenOptions={{ headerShown: false }}>
    <Probes.Screen name="Probe" component={Probe} />
    <Probes.Screen name="Top" component={TopScreen} />
  </Probes.Navigator>
)

const readyClient = { client: { logger: {} }, isClientReady: true, error: null } as BCSCApiClientContextType
const droppedClient: BCSCApiClientContextType = { client: null, isClientReady: false, error: 'config failed' }

let dispatchToStore: React.Dispatch<ReducerAction<BCDispatchAction | DispatchAction>>
let setClient: (value: BCSCApiClientContextType) => void
const setServerStatus = (status: object) => {
  mockServerStatus = status
  mockServerStatusListeners.forEach((listener) => listener())
}

const Harness: React.FC<{ outsideRoot?: React.ReactNode }> = ({ outsideRoot }) => {
  const [, dispatch] = useStore<BCState>()
  const [client, setClientState] = useState(readyClient)
  dispatchToStore = dispatch
  setClient = setClientState

  return (
    <BCSCApiClientContext.Provider value={client}>
      {outsideRoot}
      <NavigationContainer>
        <BCSCRootStack />
      </NavigationContainer>
    </BCSCApiClientContext.Provider>
  )
}

const midVerification: Partial<BCState> = {
  stateLoaded: true,
  authentication: { ...initialState.authentication, didAuthenticate: true },
  bcsc: { ...initialState.bcsc, hasAccount: true, verificationStarted: true, verificationSkipped: false, prompts },
  bcscSecure: { ...initialBCSCSecureState, inVerifyFlow: true },
}

const renderApp = (outsideRoot?: React.ReactNode) => {
  const boundaryRef = React.createRef<ErrorBoundary>()
  const screen = render(
    <ErrorBoundary ref={boundaryRef} t={(key) => key} logger={new MockLogger()}>
      <BasicAppContext initialStateOverride={midVerification}>
        <Harness outsideRoot={outsideRoot} />
      </BasicAppContext>
    </ErrorBoundary>
  )
  // What the app's error screen is showing, as "<code>: <cause>", or 'nothing' while it is not up
  const errorScreen = () => {
    const error = boundaryRef.current?.state.error
    return error ? `${error.statusCode}: ${(error.cause as Error | undefined)?.message}` : 'nothing'
  }

  return { screen, errorScreen }
}

// The store writes a factory reset makes, in its order, in one tick
const factoryResetDispatches = () => {
  dispatchToStore({ type: BCDispatchAction.CLEAR_BCSC })
  dispatchToStore({ type: BCDispatchAction.CLEAR_SECURE_STATE })
  dispatchToStore({ type: DispatchAction.DID_AUTHENTICATE, payload: [false] })
}

describe('BCSCRootStack, when the phase changes under a mounted screen', () => {
  let consoleErrorSpy: jest.SpyInstance

  beforeEach(() => {
    jest.useFakeTimers()
    // React prints every error a boundary catches; kept quiet so a failure reads as its assertion
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    mockVerifyStack = ProbeStack
    promptRenders.length = 0
    apiProbeRenders = 0
    pushTopScreen = false
    agentProbeRenders = 0
    mockServerStatus = { isAvailable: true, hasChecked: true }
  })

  afterEach(() => {
    jest.useRealTimers()
    consoleErrorSpy.mockRestore()
  })

  it('mounts the screen in the verify phase with its data', () => {
    const { screen, errorScreen } = renderApp()

    expect(screen.queryByTestId('probe')).toBeTruthy()
    expect(promptRenders.every((count) => count === 2)).toBe(true)
    expect(errorScreen()).toBe('nothing')
  })

  describe('a factory reset', () => {
    it('unmounts the screen in view without rendering it against the cleared store', () => {
      const { screen, errorScreen } = renderApp()

      act(() => {
        factoryResetDispatches()
      })

      expect(errorScreen()).toBe('nothing')
      expect(promptRenders).not.toContain(0)
      expect(screen.queryByTestId('probe')).toBeNull()
      expect(screen.queryByTestId('onboarding-stack')).toBeTruthy()
    })

    it('does the same for a screen mounted under another one', () => {
      pushTopScreen = true
      const { screen, errorScreen } = renderApp()
      act(() => {
        jest.runOnlyPendingTimers()
      })
      expect(screen.queryByTestId('top-screen')).toBeTruthy()
      expect(screen.UNSAFE_queryAllByType(Probe)).toHaveLength(1)

      act(() => {
        factoryResetDispatches()
      })

      expect(errorScreen()).toBe('nothing')
      expect(promptRenders).not.toContain(0)
      expect(screen.UNSAFE_queryAllByType(Probe)).toHaveLength(0)
      expect(screen.queryByTestId('onboarding-stack')).toBeTruthy()
    })

    it('already unmounts the screen with its first write, the one that clears the account', () => {
      const { screen, errorScreen } = renderApp()

      act(() => {
        dispatchToStore({ type: BCDispatchAction.CLEAR_BCSC })
      })

      expect(errorScreen()).toBe('nothing')
      expect(promptRenders).not.toContain(0)
      expect(screen.queryByTestId('onboarding-stack')).toBeTruthy()
    })
  })

  describe('the API client going away', () => {
    it('unmounts a screen that calls useApi() without rendering it again', () => {
      const { screen, errorScreen } = renderApp()
      const rendersBefore = apiProbeRenders

      act(() => {
        setClient(droppedClient)
      })

      expect(errorScreen()).toBe('nothing')
      expect(apiProbeRenders).toBe(rendersBefore)
      expect(screen.queryByTestId('probe')).toBeNull()
      expect(screen.queryByTestId('root-loading')).toBeTruthy()
    })
  })

  describe('a minimum build raised mid-session', () => {
    // The device-info mock reports build 142. A new object each time, as each refresh brings one
    const unsupported = () => ({ isAvailable: true, hasChecked: true, serverStatus: { minVersion: '143' } })
    let isBCSCBundleSpy: jest.SpyInstance

    beforeEach(() => {
      isBCSCBundleSpy = jest.spyOn(environment, 'isBCServicesCardBundle').mockReturnValue(true)
      mockVerifyStack = AgentProbe
    })

    afterEach(() => {
      isBCSCBundleSpy.mockRestore()
    })

    it('unmounts the screen without rendering it again, and shows one update screen however often it refreshes', () => {
      const { screen, errorScreen } = renderApp()
      expect(screen.queryByTestId('agent-probe')).toBeTruthy()
      const rendersBefore = agentProbeRenders

      act(() => setServerStatus(unsupported()))

      expect(errorScreen()).toBe('nothing')
      expect(agentProbeRenders).toBe(rendersBefore)
      expect(screen.queryByTestId('agent-probe')).toBeNull()
      expect(screen.UNSAFE_queryAllByType(MandatoryUpdate)).toHaveLength(1)

      act(() => setServerStatus(unsupported()))
      act(() => {
        jest.runOnlyPendingTimers()
      })

      expect(errorScreen()).toBe('nothing')
      expect(screen.UNSAFE_queryAllByType(MandatoryUpdate)).toHaveLength(1)
    })
  })

  // Without a phase change nothing unmounts the screen, so these show the probe does throw when rendered
  describe('with no phase change to unmount it', () => {
    it('a screen that loses its data reaches the error screen', () => {
      const { errorScreen } = renderApp()

      act(() => {
        dispatchToStore({ type: BCDispatchAction.UPDATE_VIDEO_PROMPTS, payload: [undefined] })
      })

      expect(errorScreen()).toBe('9997: PROBE: rendered with no prompts')
    })

    it("a useApi() caller outside the root's routes reaches the error screen when the client goes away", () => {
      const OutsideRoot: React.FC = () => {
        useApi()
        return null
      }
      const { errorScreen } = renderApp(<OutsideRoot />)
      expect(errorScreen()).toBe('nothing')

      act(() => {
        setClient(droppedClient)
      })

      expect(errorScreen()).toBe('9997: BCSC client error: config failed')
    })
  })
})
