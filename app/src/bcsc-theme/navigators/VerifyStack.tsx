import { createStackHeader } from '@/bcsc-theme/components/NavigationHeaders'
import { createProgressHeader } from '@/bcsc-theme/components/VerifyProgressHeader'
import { useVerificationResponseListener } from '@/bcsc-theme/features/verification-response/useVerificationResponseListener'
import { getDefaultModalOptions } from '@/bcsc-theme/navigators/stack-utils'
import { BCSCModals, BCSCScreens, BCSCStacks, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { DEFAULT_HEADER_TITLE_CONTAINER_STYLE, HelpCentreUrl } from '@/constants'
import { BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey, useDefaultStackOptions, useStore, useTheme } from '@bifold/core'
import { HeaderBackButtonProps } from '@react-navigation/elements'
import { StackActions } from '@react-navigation/native'
import { createStackNavigator } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import Developer from '../../screens/Developer'
import { createFloatingHelpMenuButton, createVerifyHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { createHeaderBackButton } from '../components/HeaderBackButton'
import { createVerifySettingsHeaderButton } from '../components/SettingsHeaderButton'
import { createVerifyHeaderBackButton } from '../components/VerifyHeaderBackButton'
import { useBCSCStack } from '../contexts/BCSCStackContext'
import TransferInstructionsScreen from '../features/account-transfer/transferee/TransferInstructionsScreen'
import TransferQRScannerScreen from '../features/account-transfer/transferee/TransferQRScannerScreen'
import { VerifyRemoveAccountConfirmationScreen } from '../features/account/RemoveAccountConfirmationScreen'
import SessionRecoveryScreen from '../features/auth/SessionRecoveryScreen'
import { VerifyChangePINScreen } from '../features/auth/VerifyChangePINScreen'
import { VerifyChangeSecurityScreen } from '../features/auth/VerifyChangeSecurityScreen'
import { ClockSkew } from '../features/modal/ClockSkew'
import { InternetDisconnected } from '../features/modal/InternetDisconnected'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import { ServiceOutage } from '../features/modal/ServiceOutage'
import { TermsOfUseUpdated } from '../features/modal/TermsOfUseUpdated'
import { VerificationSessionExpired } from '../features/modal/VerificationSessionExpired'
import AccountSetupScreen from '../features/onboarding/AccountSetupScreen'
import { VerifyPromptScreen } from '../features/onboarding/VerifyPromptScreen'
import { AutoLockScreen } from '../features/settings/AutoLockScreen'
import { NotificationSettingsScreen } from '../features/settings/NotificationSettingsScreen'
import { ProofRequestExpirationScreen } from '../features/settings/ProofRequestExpirationScreen'
import { VerifyPrivacyPolicyScreen } from '../features/settings/VerifyPrivacyPolicyScreen'
import { VerifySettingsScreen } from '../features/settings/VerifySettingsScreen'
import BirthdateLockoutScreen from '../features/verify/BirthdateLockoutScreen'
import CardScanningErrorScreen from '../features/verify/CardScanningErrorScreen'
import DeviceAuthorizationErrorScreen from '../features/verify/DeviceAuthorizationErrorScreen'
import EnterBirthdateScreen from '../features/verify/EnterBirthdate/EnterBirthdateScreen'
import IdentitySelectionScreen from '../features/verify/IdentitySelectionScreen'
import ManualSerialScreen from '../features/verify/ManualSerialScreen'
import PhotoInstructionsScreen from '../features/verify/PhotoInstructionsScreen'
import PhotoReviewScreen from '../features/verify/PhotoReviewScreen'
import { ResidentialAddressScreen } from '../features/verify/ResidentialAddressScreen'
import ScanSerialScreen from '../features/verify/ScanSerialScreen'
import SerialInstructionsScreen from '../features/verify/SerialInstructionsScreen'
import TakePhotoScreen from '../features/verify/TakePhotoScreen'
import UnknownCardTypeScreen from '../features/verify/UnknownCardTypeScreen'
import VerificationCardErrorScreen from '../features/verify/VerificationCardErrorScreen'
import VerificationMethodSelectionScreen from '../features/verify/VerificationMethodSelectionScreen'
import VerificationSuccessScreen from '../features/verify/VerificationSuccessScreen'
import EmailConfirmationScreen from '../features/verify/email/EmailConfirmationScreen'
import EmailVerifiedScreen from '../features/verify/email/EmailVerifiedScreen'
import EnterEmailScreen from '../features/verify/email/EnterEmailScreen'
import VerifyInPersonScreen from '../features/verify/in-person/VerifyInPersonScreen'
import CallBusyOrClosedScreen from '../features/verify/live-call/CallBusyOrClosedScreen'
import LiveCallScreen from '../features/verify/live-call/LiveCallScreen'
import StartCallScreen from '../features/verify/live-call/StartCallScreen'
import VerifyNotCompleteScreen from '../features/verify/live-call/VerifyNotComplete'
import AdditionalIdentificationRequiredScreen from '../features/verify/non-photo/AdditionalIdentificationRequiredScreen'
import DualIdentificationRequiredScreen from '../features/verify/non-photo/DualIdentificationRequiredScreen'
import EvidenceCaptureScreen from '../features/verify/non-photo/EvidenceCaptureScreen'
import EvidenceIDCollectionScreen from '../features/verify/non-photo/EvidenceIDCollectionScreen'
import EvidenceTypeListScreen from '../features/verify/non-photo/EvidenceTypeListScreen'
import IDPhotoInformationScreen from '../features/verify/non-photo/IDPhotoInformationScreen'
import CancelledReview from '../features/verify/send-video/CancelledReview'
import PendingReviewScreen from '../features/verify/send-video/PendingReviewScreen'
import SuccessfullySentScreen from '../features/verify/send-video/SuccessfullySentScreen'
import TakeVideoScreen from '../features/verify/send-video/TakeVideoScreen'
import UploadingScreen from '../features/verify/send-video/UploadingScreen'
import VideoExpiredScreen from '../features/verify/send-video/VideoExpiredScreen'
import VideoInstructionsScreen from '../features/verify/send-video/VideoInstructionsScreen'
import VideoReviewScreen from '../features/verify/send-video/VideoReviewScreen'
import VideoTooLongScreen from '../features/verify/send-video/VideoTooLongScreen'
import { WebViewScreen } from '../features/webview/WebViewScreen'
import useSecureActions from '../hooks/useSecureActions'
import { SystemCheckScope, useSystemChecks } from '../hooks/useSystemChecks'
import { getResumeStepRoute } from '../utils/resume-step-route'

/**
 * Header left for method selection: the settings button, which replaces the back arrow by design, with
 * the verify back owner hidden behind it. Method selection can be the stack's initial route on resume,
 * and without an owner Android back would fall through to the OS and leave the app; with one it pops
 * when a step is beneath and otherwise does nothing, matching the absent arrow.
 */
const createVerifySettingsHeaderLeft = () => {
  const VerifySettingsHeaderButton = createVerifySettingsHeaderButton()
  const HiddenVerifyBackButton = createVerifyHeaderBackButton(
    (navigation) => {
      if (navigation.canGoBack()) {
        navigation.goBack()
      }
    },
    { hidden: true }
  )
  const VerifySettingsHeaderLeft = (props: HeaderBackButtonProps) => (
    <>
      <HiddenVerifyBackButton {...props} />
      <VerifySettingsHeaderButton />
    </>
  )

  return VerifySettingsHeaderLeft
}

interface VerifyStackProps {
  /**
   * Opens the stack on the one-time verify prompt rather than the user's resume step. Set by
   * RootStack for the single mount of the prompt that follows onboarding
   */
  showVerifyPrompt?: boolean
  onVerifyPromptAnswered?: () => void
}

const VerifyStack = ({ showVerifyPrompt = false, onVerifyPromptAnswered }: VerifyStackProps) => {
  const Stack = createStackNavigator<BCSCVerifyStackParams>()
  const theme = useTheme()
  const { t } = useTranslation()
  const defaultStackOptions = useDefaultStackOptions(theme)
  const [store] = useStore<BCState>()
  const { clearAdditionalEvidence } = useSecureActions()
  const resumeRoute = getResumeStepRoute(store)
  // Opening on the prompt (rather than swapping stacks to reach it) lets prompt → setup question
  // animate as an in-stack slide. Everyone else resumes at the step they left off on.
  const initialRouteName = showVerifyPrompt ? BCSCScreens.VerifyPrompt : resumeRoute.name
  useBCSCStack(BCSCStacks.Verify)

  // Listen for verification status push notifications and add appropriate notification card
  useVerificationResponseListener()

  // Detect an expired in-progress verification session (device_code) and route to the restart screen.
  useSystemChecks(SystemCheckScope.VERIFY)

  return (
    <Stack.Navigator
      // Users resume their verification journey directly at the step they are on.
      initialRouteName={initialRouteName}
      screenOptions={{
        ...defaultStackOptions,
        headerShown: true,
        title: '',
        headerShadowVisible: false,
        headerTitleContainerStyle: DEFAULT_HEADER_TITLE_CONTAINER_STYLE,
        headerLeft: createHeaderBackButton,
        headerBackTestID: testIdWithKey(TestIds.common.back),
        headerBackTitleVisible: false,
        header: createStackHeader,
        headerRight: createVerifyHelpMenuButton({ showRestartVerification: true }),
      }}
    >
      <Stack.Screen
        name={BCSCScreens.VerifyPrompt}
        options={{
          // Root of the verify journey for a first-time verifier: no back destination, and Android back
          // is swallowed rather than popping out of the stack. The help menu offers no "Restart"
          // (verification hasn't started yet) and, the prompt's own Skip being its way to Home, "Back to
          // home" only in developer mode — where it must also count the prompt answered, or the fresh
          // prompt would stay mounted. A resumed initial step walks back here by replace, animated as a pop.
          headerLeft: createVerifyHeaderBackButton(() => undefined, { hidden: true }),
          headerRight: createVerifyHelpMenuButton({ showBackToHome: 'developerOnly', onLeave: onVerifyPromptAnswered }),
          animationTypeForReplace: 'pop',
        }}
      >
        {({ navigation }) => (
          <VerifyPromptScreen
            onAnswered={onVerifyPromptAnswered}
            // push (not replace): the prompt stays beneath as the first-time verifier's root, so the
            // first step's back button returns here, where Skip is still a real exit (it leaves the flow
            // as well as recording the skip). The step pushed is the user's resume step — AccountSetup
            // for a fresh user, their own step when they walked back here — so Continue never re-asks
            // for progress they already have.
            onContinue={() => navigation.dispatch(StackActions.push(resumeRoute.name, resumeRoute.params))}
          />
        )}
      </Stack.Screen>
      <Stack.Screen
        name={BCSCScreens.AccountSetup}
        component={AccountSetupScreen}
        options={{
          headerLeft: createVerifyHeaderBackButton(),
          gestureEnabled: false,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.IdentitySelection}
        component={IdentitySelectionScreen}
        options={{
          headerLeft: createVerifyHeaderBackButton(),
          header: createProgressHeader(1, 10),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.SessionRecovery}
        component={SessionRecoveryScreen}
        options={{ headerLeft: () => null, gestureEnabled: false }}
      />
      <Stack.Screen name={BCSCScreens.VerifyPrivacyPolicy} component={VerifyPrivacyPolicyScreen} />
      <Stack.Screen
        name={BCSCScreens.VerifyDeveloper}
        component={Developer}
        options={{ title: t('Developer.Title') }}
      />
      <Stack.Screen
        name={BCSCScreens.SerialInstructions}
        component={SerialInstructionsScreen}
        options={{ header: createProgressHeader(1, 20) }}
      />
      <Stack.Screen
        name={BCSCScreens.ManualSerial}
        component={ManualSerialScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.ScanSerial}
        component={ScanSerialScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.EnterBirthdate}
        component={EnterBirthdateScreen}
        options={{
          header: createProgressHeader(1, 60),
          headerLeft: createVerifyHeaderBackButton((navigation) => {
            if (navigation.canGoBack()) {
              // If the user has navigated to EnterBirthdate from a previous screen, go back to that screen.
              return navigation.goBack()
            }
            // If EnterBirthdate is the stack's initial route (e.g., resumed after entering a serial), go back to IdentitySelection.
            navigation.replace(BCSCScreens.IdentitySelection)
          }),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.VerificationCardError}
        component={VerificationCardErrorScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.CardScanningError}
        component={CardScanningErrorScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.UnknownCardType}
        component={UnknownCardTypeScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.DeviceAuthorizationError}
        component={DeviceAuthorizationErrorScreen}
        options={{ header: createProgressHeader(1, 40) }}
      />
      <Stack.Screen
        name={BCSCScreens.BirthdateLockout}
        component={BirthdateLockoutScreen}
        options={{ header: createProgressHeader(1, 60) }}
      />
      <Stack.Screen
        name={BCSCScreens.EnterEmail}
        component={EnterEmailScreen}
        initialParams={
          resumeRoute.name === BCSCScreens.EnterEmail
            ? (resumeRoute.params as BCSCVerifyStackParams[typeof BCSCScreens.EnterEmail])
            : undefined
        }
        options={{
          header: createProgressHeader(4, 30),
          headerLeft: createVerifyHeaderBackButton(),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.EmailConfirmation}
        component={EmailConfirmationScreen}
        options={{ header: createProgressHeader(4, 80) }}
      />
      <Stack.Screen
        name={BCSCScreens.EmailVerified}
        component={EmailVerifiedScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name={BCSCScreens.VerificationMethodSelection}
        component={VerificationMethodSelectionScreen}
        options={{
          header: createProgressHeader(5, 20),
          headerLeft: createVerifySettingsHeaderLeft(),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.VerifyInPerson}
        component={VerifyInPersonScreen}
        options={{ header: createProgressHeader(5, 70) }}
      />
      <Stack.Screen
        name={BCSCScreens.PhotoInstructions}
        component={PhotoInstructionsScreen}
        options={{ header: createProgressHeader(5, 30) }}
      />
      <Stack.Screen
        name={BCSCScreens.TakePhoto}
        component={TakePhotoScreen}
        // The header will only show on a failed camera
        options={{ header: createProgressHeader(5, 30), headerShown: false }}
      />
      <Stack.Screen
        name={BCSCScreens.PhotoReview}
        component={PhotoReviewScreen}
        options={{ header: createProgressHeader(5, 30) }}
      />
      <Stack.Screen
        name={BCSCScreens.VideoInstructions}
        component={VideoInstructionsScreen}
        options={{ header: createProgressHeader(5, 50) }}
      />
      <Stack.Screen
        name={BCSCScreens.TakeVideo}
        component={TakeVideoScreen}
        // The header will only show on a failed camera
        options={{ header: createProgressHeader(5, 50), headerShown: false }}
      />
      <Stack.Screen
        name={BCSCScreens.VideoReview}
        component={VideoReviewScreen}
        options={{
          header: createProgressHeader(5, 50),
          headerLeft: createVerifyHeaderBackButton((navigation) => {
            navigation.navigate(BCSCScreens.VideoInstructions)
          }),
          // The swipe drags TakeVideo into view as it goes, so it can't be redirected to
          // VideoInstructions without contradicting what the user is looking at. Back is the button.
          gestureEnabled: false,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.PendingReview}
        component={PendingReviewScreen}
        options={{
          header: createProgressHeader(5, 80),
          // Back leaves for Home for every verifier, progress kept: a submitted request waits on an
          // agent, not on the user, so it must not hold them out of the rest of the app (#4968). Home's
          // pending card is the way back in; "Choose another way to verify" is the in-flow way off it.
          headerLeft: createVerifyHeaderBackButton((_navigation, leaveVerification) => leaveVerification()),
          title: t('BCSC.Steps.Status'),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.CancelledReview}
        component={CancelledReview}
        options={{ header: createProgressHeader(5, 80) }}
      />
      <Stack.Screen
        name={BCSCScreens.VideoTooLong}
        component={VideoTooLongScreen}
        // Retake and Cancel are the only ways out; back would pop to TakeVideo and re-record against the
        // prompt set the over-long recording already answered. Pairs with usePreventGestureBack for Android.
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name={BCSCScreens.VideoExpired}
        component={VideoExpiredScreen}
        options={{
          headerLeft: createVerifyHeaderBackButton(
            (navigation) => {
              navigation.navigate(BCSCScreens.VideoInstructions)
            },
            { hidden: true }
          ),
          gestureEnabled: false,
        }}
      />
      <Stack.Screen
        name={BCSCScreens.EvidenceUploading}
        component={UploadingScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name={BCSCScreens.SuccessfullySent}
        component={SuccessfullySentScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name={BCSCScreens.VerificationSuccess}
        component={VerificationSuccessScreen}
        options={{ headerShown: false, gestureEnabled: false }}
      />
      <Stack.Screen
        name={BCSCScreens.AdditionalIdentificationRequired}
        component={AdditionalIdentificationRequiredScreen}
        options={{
          header: createProgressHeader(2, 30),
          headerLeft: createVerifyHeaderBackButton(),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.DualIdentificationRequired}
        component={DualIdentificationRequiredScreen}
        options={{ header: createProgressHeader(2, 30) }}
      />
      <Stack.Screen
        name={BCSCScreens.IDPhotoInformation}
        component={IDPhotoInformationScreen}
        initialParams={
          resumeRoute.name === BCSCScreens.IDPhotoInformation
            ? (resumeRoute.params as BCSCVerifyStackParams[typeof BCSCScreens.IDPhotoInformation])
            : undefined
        }
        options={{
          header: createProgressHeader(2, 50),
          // Can be the stack's initial route when the user resumes after leaving mid-capture (see
          // getResumeStepRoute); with nothing beneath it, back follows the exit policy (the prompt for
          // a first-time verifier, Home otherwise) rather than being a dead button.
          headerLeft: createVerifyHeaderBackButton(),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.EvidenceTypeList}
        component={EvidenceTypeListScreen}
        initialParams={
          resumeRoute.name === BCSCScreens.EvidenceTypeList
            ? (resumeRoute.params as BCSCVerifyStackParams[typeof BCSCScreens.EvidenceTypeList])
            : undefined
        }
        options={{
          header: createProgressHeader(2, 60),
          headerLeft: createVerifyHeaderBackButton((navigation) => {
            if (navigation.canGoBack()) {
              return navigation.goBack()
            }

            void clearAdditionalEvidence()
            navigation.replace(BCSCScreens.IdentitySelection)
          }),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.EvidenceCapture}
        component={EvidenceCaptureScreen}
        options={{ header: createProgressHeader(2, 60) }}
      />
      <Stack.Screen
        name={BCSCScreens.EvidenceIDCollection}
        component={EvidenceIDCollectionScreen}
        initialParams={
          resumeRoute.name === BCSCScreens.EvidenceIDCollection
            ? (resumeRoute.params as BCSCVerifyStackParams[typeof BCSCScreens.EvidenceIDCollection])
            : undefined
        }
        options={{
          header: createProgressHeader(2, 75),
          headerLeft: createVerifyHeaderBackButton((navigation) => {
            if (navigation.canGoBack()) {
              return navigation.goBack()
            }

            void clearAdditionalEvidence()
            navigation.replace(BCSCScreens.IdentitySelection)
          }),
        }}
      />
      <Stack.Screen name={BCSCScreens.VerifyWebView} component={WebViewScreen} />
      <Stack.Screen
        name={BCSCScreens.StartCall}
        component={StartCallScreen}
        options={{ header: createProgressHeader(5, 60) }}
      />
      <Stack.Screen name={BCSCScreens.LiveCall} component={LiveCallScreen} options={{ headerShown: false }} />
      <Stack.Screen
        name={BCSCScreens.VerifyNotComplete}
        component={VerifyNotCompleteScreen}
        options={{ header: createProgressHeader(5, 60) }}
      />
      <Stack.Screen
        name={BCSCScreens.CallBusyOrClosed}
        component={CallBusyOrClosedScreen}
        options={{ header: createProgressHeader(5, 50) }}
      />
      <Stack.Screen
        name={BCSCScreens.ResidentialAddress}
        component={ResidentialAddressScreen}
        options={{
          header: createProgressHeader(3, 50),
          headerLeft: createVerifyHeaderBackButton(),
        }}
      />
      <Stack.Screen name={BCSCScreens.VerifySettings} component={VerifySettingsScreen} />
      <Stack.Screen name={BCSCScreens.VerifyAutoLock} component={AutoLockScreen} />
      <Stack.Screen name={BCSCScreens.ProofRequestExpiry} component={ProofRequestExpirationScreen} />
      <Stack.Screen
        name={BCSCScreens.VerifyNotificationSettings}
        component={NotificationSettingsScreen}
        options={{ title: t('BCSC.Settings.Notifications') }}
      />
      <Stack.Screen name={BCSCScreens.VerifyAppSecurity} component={VerifyChangeSecurityScreen} />
      <Stack.Screen name={BCSCScreens.VerifyChangePIN} component={VerifyChangePINScreen} />

      <Stack.Screen
        name={BCSCScreens.TransferAccountInstructions}
        component={TransferInstructionsScreen}
        options={{
          // This screen can be the stack's initial route when the user resumes a transfer
          // (accountSetupType persisted); with nothing beneath it, back returns to the setup
          // question instead so the user can still choose a traditional setup. The verify back owner
          // gives Android hardware back the same destination.
          headerLeft: createVerifyHeaderBackButton((navigation) => {
            if (navigation.canGoBack()) {
              return navigation.goBack()
            }
            navigation.replace(BCSCScreens.AccountSetup)
          }),
          headerRight: createFloatingHelpMenuButton({
            webViewScreen: BCSCScreens.VerifyWebView,
            learnMoreUrl: HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES,
          }),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.TransferAccountQRScan}
        component={TransferQRScannerScreen}
        options={{
          title: t('BCSC.Screens.TransferAccountScan'),
          headerRight: createFloatingHelpMenuButton({
            webViewScreen: BCSCScreens.VerifyWebView,
            learnMoreUrl: HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES,
          }),
        }}
      />
      <Stack.Screen
        name={BCSCScreens.VerifyRemoveAccountConfirmation}
        component={VerifyRemoveAccountConfirmationScreen}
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
          headerRight: createFloatingHelpMenuButton({ webViewScreen: BCSCScreens.VerifyWebView }),
        }}
      />

      <Stack.Screen
        name={BCSCModals.VerificationSessionExpired}
        component={VerificationSessionExpired}
        options={{
          ...getDefaultModalOptions(t('BCSC.Title')),
          gestureEnabled: false,
        }}
      />

      {/* The main stack's Terms of Use check finishes after Home has painted, so a user who starts verifying
          first is here when it asks for re-acceptance. Its navigate reaches this stack, and the prompt shows
          over the verify step instead of being lost for the rest of the session. */}
      <Stack.Screen
        name={BCSCModals.TermsOfUseUpdated}
        component={TermsOfUseUpdated}
        options={{
          ...getDefaultModalOptions(t('BCSC.Title')),
          gestureEnabled: false,
        }}
      />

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

export default VerifyStack
