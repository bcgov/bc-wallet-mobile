/* eslint-disable react/prop-types -- the rule can't read a class component's typed props (as in ErrorBoundary.tsx) */
import {
  BaseNavigationContainer,
  CommonActions,
  createNavigatorFactory,
  NavigationProp,
  ParamListBase,
  StackRouter,
  useNavigationBuilder,
} from '@react-navigation/core'
import { act, render, screen } from '@testing-library/react-native'
import React from 'react'
import { Text } from 'react-native'
import { useInitialRouteUnderSystemModals } from './useInitialRouteUnderSystemModals'

// Real navigation container and router: the hook reads the container's own state, which the mocks don't model
jest.unmock('@react-navigation/native')
jest.unmock('@react-navigation/core')

// A stack with the real StackRouter that renders only the focused screen
const TestStack = createNavigatorFactory((props: any) => {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props)

  return <NavigationContent>{descriptors[state.routes[state.index].key].render()}</NavigationContent>
})()

type TestErrorBoundaryProps = {
  onError: (error: Error) => void
  children: React.ReactNode
}

class TestErrorBoundary extends React.Component<TestErrorBoundaryProps> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error) {
    this.props.onError(error)
  }

  render() {
    return this.state.hasError ? null : this.props.children
  }
}

let startNavigation: NavigationProp<ParamListBase>

const StartScreen = ({ navigation }: { navigation: NavigationProp<ParamListBase> }) => {
  startNavigation = navigation
  return <Text>Start</Text>
}
const FirstScreen = () => <Text>First</Text>
const SecondScreen = () => <Text>Second</Text>

// Like the phase stacks: the hook runs outside any screen, so it gets the container's navigation
const PhaseStack = () => {
  useInitialRouteUnderSystemModals('Start')

  return (
    <TestStack.Navigator initialRouteName="Start">
      <TestStack.Screen name="Start" component={StartScreen} />
      <TestStack.Screen name="First" component={FirstScreen} />
      <TestStack.Screen name="Second" component={SecondScreen} />
    </TestStack.Navigator>
  )
}

const renderPhaseStack = () => {
  const onError = jest.fn()

  render(
    <TestErrorBoundary onError={onError}>
      <BaseNavigationContainer>
        <PhaseStack />
      </BaseNavigationContainer>
    </TestErrorBoundary>
  )

  return { onError }
}

describe('useInitialRouteUnderSystemModals with a real navigation container', () => {
  it('lets a screen reset the stack to a single new route', () => {
    const { onError } = renderPhaseStack()

    act(() => {
      startNavigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Second' }] }))
    })

    expect(onError).not.toHaveBeenCalled()
    expect(screen.getByText('Second')).toBeTruthy()
  })

  it('lets a screen reset the stack to several new routes', () => {
    const { onError } = renderPhaseStack()

    act(() => {
      startNavigation.dispatch(CommonActions.reset({ index: 1, routes: [{ name: 'First' }, { name: 'Second' }] }))
    })

    expect(onError).not.toHaveBeenCalled()
    expect(screen.getByText('Second')).toBeTruthy()
  })
})
