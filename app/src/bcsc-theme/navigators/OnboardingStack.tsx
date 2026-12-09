import { DEFAULT_HEADER_TITLE_CONTAINER_STYLE } from '@/constants'
import Developer from '@/screens/Developer'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey, useDefaultStackOptions, useTheme } from '@bifold/core'
import { createStackNavigator } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import { createFloatingHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { createHeaderBackButton } from '../components/HeaderBackButton'
import { createStackHeader } from '../components/NavigationHeaders'
import { createOnboardingSettingsHeaderButton } from '../components/SettingsHeaderButton'
import { useBCSCStack } from '../contexts/BCSCStackContext'
import { OnboardingRemoveAccountConfirmationScreen } from '../features/account/RemoveAccountConfirmationScreen'
import { ClockSkew } from '../features/modal/ClockSkew'
import { InternetDisconnected } from '../features/modal/InternetDisconnected'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import { ServiceOutage } from '../features/modal/ServiceOutage'
import { CreatePINScreen } from '../features/onboarding/CreatePINScreen'
import { NotificationsScreen } from '../features/onboarding/NotificationsScreen'
import { OnboardingIntroScreen } from '../features/onboarding/OnboardingIntroScreen'
import { OnboardingOptInAnalyticsScreen } from '../features/onboarding/OnboardingOptInAnalyticsScreen'
import { OnboardingPrivacyPolicyScreen } from '../features/onboarding/OnboardingPrivacyPolicyScreen'
import { SecureAppScreen } from '../features/onboarding/SecureAppScreen'
import { TermsOfUseScreen } from '../features/onboarding/TermsOfUseScreen'
import { OnboardingPrivacyInformationScreen } from '../features/settings/OnboardingPrivacyInformationScreen'
import { OnboardingSettingsScreen } from '../features/settings/OnboardingSettingsScreen'
import { WebViewScreen } from '../features/webview/WebViewScreen'
import { useInitialRouteUnderSystemModals } from '../hooks/useInitialRouteUnderSystemModals'
import { BCSCModals, BCSCOnboardingStackParams, BCSCScreens, BCSCStacks } from '../types/navigators'
import { getDefaultModalOptions } from './stack-utils'

/**
 * Renders the onboarding stack. These screens are shown to the user only **once**, when they first
 * install the app. (The one-time welcome/intro is also shown to already-onboarded users on launch
 * via AuthStack — see its AuthIntro screen.)
 *
 * @returns {*} {React.ReactElement} The OnboardingStack component.
 */
const OnboardingStack = (): React.ReactElement => {
  const { t } = useTranslation()
  const theme = useTheme()
  const Stack = createStackNavigator<BCSCOnboardingStackParams>()
  const defaultStackOptions = useDefaultStackOptions(theme)
  useBCSCStack(BCSCStacks.Onboarding)
  useInitialRouteUnderSystemModals(BCSCScreens.OnboardingIntro)

  return (
    <Stack.Navigator
      initialRouteName={BCSCScreens.OnboardingIntro}
      screenOptions={{
        ...defaultStackOptions,
        headerShown: false,
        title: '',
        headerShadowVisible: false,
        headerBackTitleVisible: false,
        headerBackTestID: testIdWithKey(TestIds.common.back),
        headerBackAccessibilityLabel: t('Global.Back'),
        headerTitleContainerStyle: DEFAULT_HEADER_TITLE_CONTAINER_STYLE,
        headerLeft: createHeaderBackButton,
        header: createStackHeader,
        headerRight: createFloatingHelpMenuButton({ webViewScreen: BCSCScreens.OnboardingWebView }),
      }}
    >
      <Stack.Screen
        name={BCSCScreens.OnboardingIntro}
        options={{
          headerShown: true,
          // First screen in the stack — no destination to go back to.
          headerLeft: createOnboardingSettingsHeaderButton(),
        }}
      >
        {({ navigation }) => (
          <OnboardingIntroScreen onContinue={() => navigation.navigate(BCSCScreens.OnboardingPrivacyPolicy)} />
        )}
      </Stack.Screen>
      <Stack.Screen
        name={BCSCScreens.OnboardingDeveloper}
        component={Developer}
        options={{
          title: t('Developer.DeveloperMode'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingPrivacyPolicy}
        component={OnboardingPrivacyPolicyScreen}
        options={{
          title: t('BCSC.Onboarding.PrivacyPolicyTitle'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingPrivacyInformation}
        component={OnboardingPrivacyInformationScreen}
        options={{
          title: t('BCSC.Screens.PrivacyInformation'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingOptInAnalytics}
        component={OnboardingOptInAnalyticsScreen}
        options={{
          headerShown: true,
          title: t('BCSC.Settings.Analytics'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingTermsOfUse}
        component={TermsOfUseScreen}
        options={{
          title: t('BCSC.Onboarding.TermsOfUseTitle'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingNotifications}
        component={NotificationsScreen}
        options={{
          title: t('BCSC.Onboarding.NotificationsTitle'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingSecureApp}
        component={SecureAppScreen}
        options={{
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingCreatePIN}
        component={CreatePINScreen}
        options={{
          title: t('BCSC.Onboarding.SecureAppPINTitle'),
          headerShown: true,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingSettings}
        component={OnboardingSettingsScreen}
        options={{
          headerShown: true,
          title: t('BCSC.Screens.Settings'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingWebView}
        component={WebViewScreen}
        options={({ route }) => ({
          headerShown: true,
          title: route.params.title,
        })}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingRemoveAccountConfirmation}
        component={OnboardingRemoveAccountConfirmationScreen}
        options={() => ({
          headerShown: true,
          title: t('BCSC.Account.RemoveAccount'),
        })}
      />

      {/* React navigation docs suggest modals at bottom of stack */}
      <Stack.Screen
        name={BCSCModals.InternetDisconnected}
        component={InternetDisconnected}
        options={{
          ...getDefaultModalOptions(t('BCSC.Title')),
          gestureEnabled: false,
        }}
      />

      <Stack.Screen
        name={BCSCModals.MandatoryUpdate}
        component={MandatoryUpdate}
        options={{
          ...getDefaultModalOptions(t('BCSC.Title')),
          gestureEnabled: false,
        }}
      />

      <Stack.Screen
        name={BCSCModals.ClockSkew}
        component={ClockSkew}
        options={{
          ...getDefaultModalOptions(''),
          gestureEnabled: false,
          headerRight: createFloatingHelpMenuButton({ webViewScreen: BCSCScreens.OnboardingWebView }),
        }}
      />

      {/* VerificationSessionExpired is intentionally NOT registered here: this is the post-reset
          destination stack, and an overlapping route name would let React Navigation preserve the
          modal across the stack swap so it never dismisses. See issue #4050. */}

      <Stack.Screen
        name={BCSCModals.ServiceOutage}
        component={ServiceOutage}
        options={{
          ...getDefaultModalOptions(t('BCSC.Title')),
          headerLeft: createHeaderBackButton,
          headerBackTestID: testIdWithKey(TestIds.common.back),
        }}
      />
    </Stack.Navigator>
  )
}

export default OnboardingStack
