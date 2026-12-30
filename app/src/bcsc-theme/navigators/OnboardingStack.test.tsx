import { BasicAppContext } from '@mocks/helpers/app'
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native'
import { act, render } from '@testing-library/react-native'
import React from 'react'
import { BCSCModals, BCSCOnboardingStackParams } from '../types/navigators'
import OnboardingStack from './OnboardingStack'

// The shared mocks replace React Navigation with stubs; the options a route ends up with are the real navigator's
jest.unmock('@react-navigation/native')
jest.unmock('@react-navigation/core')
jest.mock('../components/NavigationHeaders', () => ({ createStackHeader: () => null }))
jest.mock('../../screens/Developer', () => 'Developer')
jest.mock('../features/account/RemoveAccountConfirmationScreen', () => ({
  OnboardingRemoveAccountConfirmationScreen: 'OnboardingRemoveAccountConfirmationScreen',
}))
jest.mock('../features/modal/ClockSkew', () => ({ ClockSkew: 'ClockSkew' }))
jest.mock('../features/modal/InternetDisconnected', () => ({ InternetDisconnected: 'InternetDisconnected' }))
jest.mock('../features/modal/MandatoryUpdate', () => ({ MandatoryUpdate: 'MandatoryUpdate' }))
jest.mock('../features/onboarding/CreatePINScreen', () => ({ CreatePINScreen: 'CreatePINScreen' }))
jest.mock('../features/onboarding/NotificationsScreen', () => ({ NotificationsScreen: 'NotificationsScreen' }))
jest.mock('../features/onboarding/OnboardingIntroScreen', () => ({ OnboardingIntroScreen: 'OnboardingIntroScreen' }))
jest.mock('../features/onboarding/OnboardingOptInAnalyticsScreen', () => ({
  OnboardingOptInAnalyticsScreen: 'OnboardingOptInAnalyticsScreen',
}))
jest.mock('../features/onboarding/OnboardingPrivacyPolicyScreen', () => ({
  OnboardingPrivacyPolicyScreen: 'OnboardingPrivacyPolicyScreen',
}))
jest.mock('../features/onboarding/SecureAppScreen', () => ({ SecureAppScreen: 'SecureAppScreen' }))
jest.mock('../features/onboarding/TermsOfUseScreen', () => ({ TermsOfUseScreen: 'TermsOfUseScreen' }))
jest.mock('../features/settings/OnboardingPrivacyInformationScreen', () => ({
  OnboardingPrivacyInformationScreen: 'OnboardingPrivacyInformationScreen',
}))
jest.mock('../features/settings/OnboardingSettingsScreen', () => ({
  OnboardingSettingsScreen: 'OnboardingSettingsScreen',
}))
jest.mock('../features/webview/WebViewScreen', () => ({ WebViewScreen: 'WebViewScreen' }))

const renderStack = () => {
  const navigation = createNavigationContainerRef<BCSCOnboardingStackParams>()
  render(
    <BasicAppContext>
      <NavigationContainer ref={navigation}>
        <OnboardingStack />
      </NavigationContainer>
    </BasicAppContext>
  )

  return navigation
}

describe('OnboardingStack', () => {
  it('shows the stack header on every route', () => {
    const navigation = renderStack()

    navigation.getRootState().routeNames.forEach((name) => {
      act(() => navigation.navigate({ name, params: { title: 'Help' } } as never))

      const shown = { name: navigation.getCurrentRoute()?.name, ...navigation.getCurrentOptions() }
      expect(shown).toMatchObject({ name, headerShown: true })
    })
  })

  it('registers the system modals and no other', () => {
    const modals: string[] = Object.values(BCSCModals)

    expect(
      renderStack()
        .getRootState()
        .routeNames.filter((name) => modals.includes(name))
    ).toEqual([BCSCModals.InternetDisconnected, BCSCModals.MandatoryUpdate, BCSCModals.ClockSkew])
  })
})
