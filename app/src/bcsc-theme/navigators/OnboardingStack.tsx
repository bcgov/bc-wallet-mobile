import { DEFAULT_HEADER_TITLE_CONTAINER_STYLE } from '@/constants'
import Developer from '@/screens/Developer'
import { useDefaultStackOptions, useTheme } from '@bifold/core'
import { createStackNavigator } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import { createFloatingHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { createHeaderBackButton } from '../components/HeaderBackButton'
import { createStackHeader } from '../components/NavigationHeaders'
import { createOnboardingSettingsHeaderButton } from '../components/SettingsHeaderButton'
import { useBCSCStack } from '../contexts/BCSCStackContext'
import { OnboardingRemoveAccountConfirmationScreen } from '../features/account/RemoveAccountConfirmationScreen'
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
import { BCSCOnboardingStackParams, BCSCScreens, BCSCStacks } from '../types/navigators'
import { renderSystemModals } from './system-modals'

const Stack = createStackNavigator<BCSCOnboardingStackParams>()

/**
 * Renders the onboarding stack. These screens are shown to the user only **once**, when they first
 * install the app. (The one-time welcome/intro is also shown to already-onboarded users on launch
 * via AuthStack — see its AuthIntro screen.)
 *
 * @returns The OnboardingStack component.
 */
const OnboardingStack = (): React.ReactElement => {
  const { t } = useTranslation()
  const theme = useTheme()
  const defaultStackOptions = useDefaultStackOptions(theme)
  useBCSCStack(BCSCStacks.Onboarding)

  return (
    <Stack.Navigator
      initialRouteName={BCSCScreens.OnboardingIntro}
      screenOptions={{
        ...defaultStackOptions,
        title: '',
        headerShadowVisible: false,
        headerBackTitleVisible: false,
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
          title: t('Developer.Title'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingPrivacyPolicy}
        component={OnboardingPrivacyPolicyScreen}
        options={{
          title: t('BCSC.Onboarding.PrivacyPolicyTitle'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingPrivacyInformation}
        component={OnboardingPrivacyInformationScreen}
        options={{
          title: t('BCSC.Screens.PrivacyInformation'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingOptInAnalytics}
        component={OnboardingOptInAnalyticsScreen}
        options={{
          title: t('BCSC.Settings.Analytics'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingTermsOfUse}
        component={TermsOfUseScreen}
        options={{
          title: t('BCSC.Onboarding.TermsOfUseTitle'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingNotifications}
        component={NotificationsScreen}
        options={{
          title: t('BCSC.Onboarding.NotificationsTitle'),
        }}
      />
      <Stack.Screen name={BCSCScreens.OnboardingSecureApp} component={SecureAppScreen} />
      <Stack.Screen
        name={BCSCScreens.OnboardingCreatePIN}
        component={CreatePINScreen}
        options={{
          title: t('BCSC.Onboarding.SecureAppPINTitle'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingSettings}
        component={OnboardingSettingsScreen}
        options={{
          title: t('BCSC.Screens.Settings'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingWebView}
        component={WebViewScreen}
        options={({ route }) => ({
          title: route.params.title,
        })}
      />
      <Stack.Screen
        name={BCSCScreens.OnboardingRemoveAccountConfirmation}
        component={OnboardingRemoveAccountConfirmationScreen}
        options={() => ({
          title: t('BCSC.Account.RemoveAccount'),
        })}
      />

      {/* React navigation docs suggest modals at bottom of stack */}
      {renderSystemModals(t, BCSCScreens.OnboardingWebView)}
    </Stack.Navigator>
  )
}

export default OnboardingStack
