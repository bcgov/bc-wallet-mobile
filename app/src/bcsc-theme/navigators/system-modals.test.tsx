import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native'
import { createStackNavigator } from '@react-navigation/stack'
import { act, render } from '@testing-library/react-native'
import { TFunction } from 'i18next'
import React from 'react'
import { createFloatingHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { BCSCModals, BCSCScreens, BCSCSystemModalParams } from '../types/navigators'
import { renderSystemModals } from './system-modals'

// The shared mocks replace React Navigation with stubs; what a navigator makes of the group is its own behaviour
jest.unmock('@react-navigation/native')
jest.unmock('@react-navigation/core')
jest.mock('../components/FloatingHelpMenuHeaderButton', () => ({
  createFloatingHelpMenuButton: jest.fn(() => () => null),
}))
jest.mock('../features/modal/InternetDisconnected', () => ({ InternetDisconnected: () => null }))
jest.mock('../features/modal/MandatoryUpdate', () => ({ MandatoryUpdate: () => null }))
jest.mock('../features/modal/ClockSkew', () => ({ ClockSkew: () => null }))

type PhaseParams = BCSCSystemModalParams & { First: undefined }

const Stack = createStackNavigator<PhaseParams>()
const t = ((key: string) => key) as unknown as TFunction
const stackHelpMenu = () => null

const openModal = (modal: keyof BCSCSystemModalParams) => {
  const navigation = createNavigationContainerRef<PhaseParams>()
  render(
    <NavigationContainer ref={navigation}>
      <Stack.Navigator screenOptions={{ headerRight: stackHelpMenu }}>
        <Stack.Screen name="First">{() => null}</Stack.Screen>
        {renderSystemModals(t, BCSCScreens.AuthWebView)}
      </Stack.Navigator>
    </NavigationContainer>
  )
  act(() => navigation.navigate(modal))

  return navigation
}

describe('renderSystemModals', () => {
  it.each([
    [BCSCModals.InternetDisconnected, 'BCSC.Title'],
    [BCSCModals.MandatoryUpdate, 'BCSC.Title'],
    [BCSCModals.ClockSkew, ''],
  ] as const)('registers %s as a modal that no swipe dismisses', (modal, title) => {
    const navigation = openModal(modal)

    expect(navigation.getCurrentRoute()?.name).toBe(modal)
    expect(navigation.getCurrentOptions()).toMatchObject({
      presentation: 'modal',
      headerShown: true,
      gestureEnabled: false,
      title,
    })
  })

  it("keeps the phase stack's own help menu, except on the clock modal, whose menu opens the stack's web view", () => {
    expect(openModal(BCSCModals.InternetDisconnected).getCurrentOptions()).toMatchObject({ headerRight: stackHelpMenu })
    expect(openModal(BCSCModals.MandatoryUpdate).getCurrentOptions()).toMatchObject({ headerRight: stackHelpMenu })
    expect(openModal(BCSCModals.ClockSkew).getCurrentOptions()).not.toMatchObject({ headerRight: stackHelpMenu })
    expect(createFloatingHelpMenuButton).toHaveBeenLastCalledWith({ webViewScreen: BCSCScreens.AuthWebView })
  })
})
