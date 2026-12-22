import { HelpCentreUrl, STACK_LOADING_REVEAL_DELAY_MS, SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import {
  CredentialDetails,
  Screens,
  Stacks,
  testIdWithKey,
  TOKENS,
  useDefaultStackOptions,
  useServices,
  useTheme,
  useTour,
} from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { createStackNavigator, StackNavigationProp } from '@react-navigation/stack'
import { ComponentProps, PropsWithChildren, ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import Developer from '../../screens/Developer'
import { createFloatingHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { createHeaderBackButton } from '../components/HeaderBackButton'
import { WaitingScreenContent } from '../components/WaitingScreenContent'
import { useBCSCAccount } from '../contexts/BCSCAccountContext'
import { LoadingScreen, useLoadingScreen } from '../contexts/BCSCLoadingContext'
import { useBCSCStack } from '../contexts/BCSCStackContext'
import { useServerStatus } from '../contexts/ServerStatusContext'
import TransferScanLockoutScreen from '../features/account-transfer/transferee/TransferScanLockoutScreen'
import TransferQRDisplayScreen from '../features/account-transfer/transferer/TransferQRDisplayScreen'
import TransferQRInformationScreen from '../features/account-transfer/transferer/TransferQRInformationScreen'
import TransferSuccessScreen from '../features/account-transfer/transferer/TransferSuccessScreen'
import AccountDetailsScreen from '../features/account/AccountDetailsScreen'
import { AccountRenewalFinalWarningScreen } from '../features/account/AccountRenewalFinalWarningScreen'
import { AccountRenewalFirstWarningScreen } from '../features/account/AccountRenewalFirstWarningScreen'
import { AccountRenewalInformationScreen } from '../features/account/AccountRenewalInformationScreen'
import EditNicknameScreen from '../features/account/EditNicknameScreen'
import { MainRemoveAccountConfirmationScreen } from '../features/account/RemoveAccountConfirmationScreen'
import { ReverifyAccountScreen } from '../features/account/ReverifyAccountScreen'
import TransferAgeRestrictionScreen from '../features/account/TransferAgeRestrictionScreen'
import { AgentReadyGate, BifoldScope, withAgentReadyGate } from '../features/agent'
import { MainChangePINScreen } from '../features/auth/MainChangePINScreen'
import { MainChangeSecurityScreen } from '../features/auth/MainChangeSecurityScreen'
import { useConnectionInvitationDeepLink } from '../features/connection-invitation'
import ContactChatScreen from '../features/contacts/ContactChatScreen'
import ContactDetailsScreen from '../features/contacts/ContactDetailsScreen'
import ContactJSONDetailsScreen from '../features/contacts/ContactJSONDetailsScreen'
import ContactsScreen from '../features/contacts/ContactsScreen'
import EditContactNameScreen from '../features/contacts/EditContactNameScreen'
import RemoveContactScreen from '../features/contacts/RemoveContactScreen'
import WhatAreContactsScreen from '../features/contacts/WhatAreContactsScreen'
import CredentialJSONDetailsScreen from '../features/credentials/CredentialJSONDetailsScreen'
import { ClockSkew } from '../features/modal/ClockSkew'
import { DeviceInvalidated } from '../features/modal/DeviceInvalidated'
import { InternetDisconnected } from '../features/modal/InternetDisconnected'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import { ServiceOutage } from '../features/modal/ServiceOutage'
import { TermsOfUseUpdated } from '../features/modal/TermsOfUseUpdated'
import { VerifyPromptScreen } from '../features/onboarding/VerifyPromptScreen'
import { pairingPayloadToServiceLoginParams, usePairingService } from '../features/pairing'
import ManualPairingCode from '../features/pairing/ManualPairing'
import PairingConfirmation from '../features/pairing/PairingConfirmation'
import { createBifoldNavigationAdapter } from '../features/qr-core/BifoldNavigationAdapter'
import ConnectionLoadingScreen from '../features/qr-core/ConnectionLoadingScreen'
import ProofRequestStackScreen from '../features/qr-core/ProofRequestStackScreen'
import { ServiceNoticeScreen } from '../features/service-notice/ServiceNoticeScreen'
import { ServiceLoginScreen } from '../features/services/ServiceLoginScreen'
import { AutoLockScreen } from '../features/settings/AutoLockScreen'
import { ConfigureMediatorScreen } from '../features/settings/ConfigureMediatorScreen'
import { ForgetAllPairingsScreen } from '../features/settings/ForgetAllPairingsScreen'
import { MainPrivacyPolicyScreen } from '../features/settings/MainPrivacyPolicyScreen'
import { MainSettingsScreen } from '../features/settings/MainSettingsScreen'
import { NotificationSettingsScreen } from '../features/settings/NotificationSettingsScreen'
import { ProofRequestExpirationScreen } from '../features/settings/ProofRequestExpirationScreen'
import { MainResetWalletConfirmationScreen } from '../features/settings/ResetWalletConfirmationScreen'
import { useVerificationResponseListener } from '../features/verification-response/useVerificationResponseListener'
import AlreadyVerifiedSuccessScreen from '../features/verify/AlreadyVerifiedSuccessScreen'
import CancelledReview from '../features/verify/send-video/CancelledReview'
import VerificationSuccessScreen from '../features/verify/VerificationSuccessScreen'
import { WebViewScreen } from '../features/webview/WebViewScreen'
import { SystemCheckScope, useSystemChecks } from '../hooks/useSystemChecks'
import { useVerificationState } from '../state/verification/useVerificationState'
import { BCSCMainStackParams, BCSCModals, BCSCScreens, BCSCStacks } from '../types/navigators'
import { getMainStackHeaderOptions } from './header-options'
import QRCoreStack from './QRCoreStack'
import { getDefaultModalOptions } from './stack-utils'
import BCSCTabStack from './TabStack'

type CredentialDetailsProps = ComponentProps<typeof CredentialDetails>

const ScopedCredentialDetails = (props: CredentialDetailsProps) => {
  const { t } = useTranslation()
  const navigation = useMemo(() => createBifoldNavigationAdapter(props.navigation, { t }), [props.navigation, t])
  return (
    <AgentReadyGate testID={testIdWithKey(TestIds.credential.details.loading)}>
      <CredentialDetails {...props} navigation={navigation} />
    </AgentReadyGate>
  )
}

const VerifyPromptScreenNoSkip = () => <VerifyPromptScreen showSkip={false} />

// Contact screens call Bifold connection hooks (useConnections / useConnectionById)
// that require the providers BifoldScope only mounts once the agent is ready.
// Gate them so an early mount — a cold-start quick-tap into Settings → Contacts,
// or navigation state restoring onto a deep contact screen — shows the loading/
// retry state instead of crashing on a missing ConnectionProvider.
const ScopedContacts = withAgentReadyGate(ContactsScreen, testIdWithKey(TestIds.main.contacts.loading))
const ScopedContactDetails = withAgentReadyGate(
  ContactDetailsScreen,
  testIdWithKey(TestIds.main.contactDetails.loading)
)
const ScopedEditContactName = withAgentReadyGate(
  EditContactNameScreen,
  testIdWithKey(TestIds.main.contactEditName.loading)
)
const ScopedRemoveContact = withAgentReadyGate(RemoveContactScreen, testIdWithKey(TestIds.main.contactRemove.loading))

// Bifold's Connection screen, and the offer or proof request it renders, read the agent as they render
// and throw without one. Every way in waits for the agent, but it can be torn down under the screen
// (a factory reset, a restart that fails), so the screen waits behind the gate as well.
const ScopedConnectionLoading = withAgentReadyGate(
  ConnectionLoadingScreen,
  testIdWithKey(TestIds.main.connectionLoading.loading)
)

/**
 * Holds the loading screen until the system checks that decide the Home notification card have settled,
 * in addition to the server status check. Home renders that card straight out of the store, so a check
 * resolving after paint swaps the card in front of the user (e.g. "Start verification" flipping to
 * "Verified"). The caller passes settled at once for a batch with no such check (see `holdsForChecks`), such
 * as the Terms of Use fetch after a fresh skip: a slide into this stack then carries Home rather than a
 * blank card. Capped by {@link SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS} so a hung request can't strand the
 * app. The checks run once per session and once more for each verification request made during it (see
 * SystemCheckSessionProvider), so this holds on the session's first mount of the stack and on the first
 * mount after such a request; any other mount finds them settled and shows Home at once.
 *
 * @param hasSettled - Whether the checks that decide the Home card have finished running.
 * @returns Whether the loading screen should still be shown.
 */
const useSystemCheckLoadingGate = (hasSettled: boolean) => {
  const [waitedTooLong, setWaitedTooLong] = useState(false)

  useEffect(() => {
    if (hasSettled) {
      return
    }

    const timeoutId = setTimeout(() => setWaitedTooLong(true), SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS)

    return () => clearTimeout(timeoutId)
  }, [hasSettled])

  return !hasSettled && !waitedTooLong
}

/**
 * This stack's loading state inside its own card, for a mount the root slides in: a plain backdrop that
 * becomes the waiting screen once the wait outlasts the slide. Mounted late rather than hidden, as hidden
 * loading views must not animate. It covers the navigator, so touches do not reach it.
 */
const StackLoadingScreen = ({ message }: { message: string }) => {
  const { ColorPalette } = useTheme()
  const [revealed, setRevealed] = useState(false)

  useEffect(() => {
    const timeoutId = setTimeout(() => setRevealed(true), STACK_LOADING_REVEAL_DELAY_MS)

    return () => clearTimeout(timeoutId)
  }, [])

  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: ColorPalette.brand.primaryBackground }]}
      testID={testIdWithKey(TestIds.main.loadingGate)}
      accessible
      accessibilityViewIsModal
    >
      {revealed ? <WaitingScreenContent message={message} /> : null}
    </View>
  )
}

/**
 * The stack's card: the navigator, with the stack's own loading view over it while one is up. The
 * navigator is hidden from assistive technology while covered, as it is during the tour, and the
 * loading view is its sibling, so it stays reachable.
 */
const StackCard = ({
  navigatorHidden,
  loadingView,
  children,
}: PropsWithChildren<{ navigatorHidden: boolean; loadingView: ReactNode }>) => (
  <>
    <View style={{ flex: 1 }} importantForAccessibility={navigatorHidden ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
    {loadingView}
  </>
)

interface MainStackProps {
  /**
   * The root cut to this stack instead of sliding it in. Read at mount: with nothing sliding, a wait at
   * mount shows the waiting screen at once (a verified session's first Home, loading the account).
   */
  enteredByCut?: boolean
}

const MainStack = ({ enteredByCut = false }: MainStackProps) => {
  const { currentStep } = useTour()
  const { isLoadingAccount } = useBCSCAccount()
  const { isVerified } = useVerificationState()
  const theme = useTheme()
  const { t } = useTranslation()
  const Stack = createStackNavigator<BCSCMainStackParams>()
  const defaultStackOptions = useDefaultStackOptions(theme)
  const pairingService = usePairingService()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const navigation = useNavigation<StackNavigationProp<BCSCMainStackParams>>()
  // Consume any cold-start pairing request once and use it to seed the initial route
  const [pendingPairing] = useState(() => pairingService.consumePendingPairing())
  const pairingInitialParams = useMemo(() => {
    if (!pendingPairing) {
      return undefined
    }

    const { serviceTitle, pairingCode } = pendingPairing

    if (!serviceTitle || !pairingCode) {
      logger?.error(
        `[MainStack] Pending pairing missing fields: serviceTitle=${serviceTitle ?? 'missing'}, pairingCode=${
          pairingCode ?? 'missing'
        }`
      )
      return undefined
    }

    return pairingPayloadToServiceLoginParams(pendingPairing)
  }, [logger, pendingPairing])

  const initialRouteName = pairingInitialParams ? BCSCScreens.ServiceLogin : BCSCStacks.Tab

  const mainStackChecks = useSystemChecks(SystemCheckScope.MAIN_STACK)
  const { hasChecked: serverStatusChecked } = useServerStatus()
  const { isLoading: overlayUpNow } = useLoadingScreen()
  // Decided at mount: a loading state here uses the global overlay when one is already up (the startup
  // overlay on a cold start, a loader hiding the root's route change) or when the root cut to this stack,
  // as nothing slides then. Otherwise it stays inside this card, so a root slide into this stack never
  // blanks the whole app for its first frames
  const [usesGlobalOverlay] = useState(() => overlayUpNow || enteredByCut)
  const StackLoadingGate = usesGlobalOverlay ? LoadingScreen : StackLoadingScreen
  // A batch that can't change the Home card resolves after paint. A verified batch can: its id-token checks
  // deactivate a card IAS has expired since the last session. The session's first Home waits for it behind
  // the waiting screen already up, while a slide in after verifying mid-session still shows Home at once
  const holdsForChecks = mainStackChecks.decidesHomeCard || (isVerified && usesGlobalOverlay)
  const isAwaitingSystemChecks = useSystemCheckLoadingGate(
    (mainStackChecks.hasSettled || !holdsForChecks) && serverStatusChecked
  )
  // The tour and this stack's own loading view both hide the screens beneath them from assistive technology
  const navigatorHidden = currentStep !== undefined || (isAwaitingSystemChecks && !usesGlobalOverlay)
  useBCSCStack(BCSCStacks.Main)

  // Accept connection-invitation deep links (e.g. from the showcase) once the
  // agent is ready and route to the Connection screen (#2288).
  useConnectionInvitationDeepLink()

  useEffect(() => {
    // While the account loads only the loading view renders, so no navigator could show the screen.
    // Staying unsubscribed makes PairingService buffer a request that arrives meanwhile.
    if (isLoadingAccount) {
      return
    }

    const unsubscribe = pairingService.onNavigationRequest(({ screen, params }) => {
      if (screen === BCSCScreens.ServiceLogin) {
        navigation.navigate(BCSCScreens.ServiceLogin, params as BCSCMainStackParams[BCSCScreens.ServiceLogin])
      }
    })

    // After subscribing: processing a pending request emits only to the listeners registered by then
    pairingService.processPendingPairing()

    return unsubscribe
  }, [pairingService, navigation, isLoadingAccount])

  useVerificationResponseListener()

  // Replaces rather than overlays the stack: unmounting the navigator while the account loads drops any
  // navigation state it would inherit (its own, when it remounts under BCSCIdTokenProvider with
  // VerificationSuccess focused), so it comes back on initialRouteName instead of stranding the user there.
  // The account loads once per session, above the root's route, so this is the session's first mount only.
  if (isLoadingAccount) {
    return <StackLoadingGate message={t('BCSC.Loading.AppStartup')} />
  }

  // Overlays rather than replaces the stack: the checks themselves navigate to screens registered
  // below (terms of use, service outage), so the navigator has to stay mounted
  const loadingView = isAwaitingSystemChecks ? <StackLoadingGate message={t('BCSC.Loading.AppStartup')} /> : null

  return (
    <StackCard navigatorHidden={navigatorHidden} loadingView={loadingView}>
      <BifoldScope>
        <Stack.Navigator
          initialRouteName={initialRouteName}
          screenOptions={{
            ...defaultStackOptions,
            headerShown: false,
            title: '',
            ...getMainStackHeaderOptions(),
          }}
        >
          <Stack.Screen
            name={BCSCScreens.Contacts}
            component={ScopedContacts}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Contacts.Title'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.WhatAreContacts}
            component={WhatAreContactsScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Contacts.Title'),
              headerRight: () => null,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ContactDetails}
            component={ScopedContactDetails}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Contacts.Details.Title'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.EditContactName}
            component={ScopedEditContactName}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Contacts.EditName.HeaderTitle'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ContactJSONDetails}
            component={ContactJSONDetailsScreen}
            options={({ route }) => ({
              headerShown: true,
              title: route.params?.title ?? t('BCSC.Contacts.JSON.Title'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.CredentialJSONDetails}
            component={CredentialJSONDetailsScreen}
            options={{
              headerShown: true,
              title: t('Credentials.JSONDetailsTitle'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.ContactChat}
            component={ContactChatScreen}
            options={() => ({
              headerShown: true,
              title: '',
            })}
          />
          <Stack.Screen
            name={BCSCScreens.RemoveContact}
            component={ScopedRemoveContact}
            options={() => ({
              ...getDefaultModalOptions(t('BCSC.Contacts.Remove.HeaderTitle')),
            })}
          />
          <Stack.Screen
            name={BCSCStacks.Tab}
            component={BCSCTabStack}
            options={{
              animationEnabled: false,
            }}
          />
          <Stack.Screen
            name={BCSCScreens.QRCore}
            component={QRCoreStack}
            options={{
              headerShown: false,
            }}
          />
          <Stack.Screen
            name={BCSCScreens.ConnectionLoading}
            component={ScopedConnectionLoading}
            options={({ route }) => {
              // Offers / proof requests opened from a home notification land directly on
              // the offer / request view, so keep the default back button — backing out
              // leaves the notification pending (in its read state) instead of forcing
              // an accept / decline. QR-scan entries (oobRecordId) run the connection
              // handshake, where backing out mid-exchange isn't supported — the loading
              // placeholder has its own cancel affordance.
              const { credentialId, proofId } = route.params
              if (credentialId || proofId) {
                return {
                  headerShown: true,
                  title: credentialId ? t('Screens.CredentialOffer') : t('Screens.ProofRequest'),
                }
              }

              return {
                headerShown: true,
                headerLeft: () => null,
                gestureEnabled: false,
                title: t('BCSC.Scan.Connecting'),
              }
            }}
          />
          {/* The credential picker that a proof request's "Change credential" link opens. The stack
              renders its own header, styled through TOKENS.OBJECT_SCREEN_CONFIG (container-imp). */}
          <Stack.Screen name={Stacks.ProofRequestsStack} component={ProofRequestStackScreen} />
          <Stack.Screen
            name={Screens.CredentialDetails}
            component={ScopedCredentialDetails}
            options={{
              headerShown: true,
              title: t('Screens.CredentialDetails'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.EditNickname}
            component={EditNicknameScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Screens.Nickname'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.AccountDetails}
            component={AccountDetailsScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Screens.AccountDetails'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.MainSettings}
            component={MainSettingsScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Screens.Settings'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.MainAutoLock}
            component={AutoLockScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Settings.AutoLockTime'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.ProofRequestExpiry}
            component={ProofRequestExpirationScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Settings.ProofRequestExpiry'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.ConfigureMediator}
            component={ConfigureMediatorScreen}
            options={{
              headerShown: true,
              title: t('BCSC.ConfigureMediator.ScreenTitle'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.MainNotificationSettings}
            component={NotificationSettingsScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Settings.Notifications'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.MainAppSecurity}
            component={MainChangeSecurityScreen}
            options={{
              headerShown: true,
              title: t('BCSC.Settings.AppSecurity.ScreenTitle'),
            }}
          />
          <Stack.Screen
            name={BCSCScreens.MainChangePIN}
            component={MainChangePINScreen}
            options={({ route }) => ({
              headerShown: true,
              title: route.params?.isChangingExistingPIN
                ? t('BCSC.ChangePIN.ScreenTitle')
                : t('BCSC.Settings.ChangePIN.ScreenTitle'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ManualPairingCode}
            component={ManualPairingCode}
            options={() => ({
              headerShown: true,
              headerRight: createFloatingHelpMenuButton({
                webViewScreen: BCSCScreens.MainWebView,
                learnMoreUrl: HelpCentreUrl.COMPUTER_LOGIN,
              }),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.TransferScanLockout}
            component={TransferScanLockoutScreen}
            options={() => ({
              headerShown: true,
              headerRight: createFloatingHelpMenuButton({
                webViewScreen: BCSCScreens.MainWebView,
                learnMoreUrl: HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES,
              }),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainWebView}
            component={WebViewScreen}
            options={({ route }) => ({
              headerShown: true,
              title: route.params.title,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ServiceNotice}
            component={ServiceNoticeScreen}
            options={{ headerShown: true }}
          />
          <Stack.Screen name={BCSCScreens.PairingConfirmation} component={PairingConfirmation} />
          <Stack.Screen
            name={BCSCScreens.MainRemoveAccountConfirmation}
            component={MainRemoveAccountConfirmationScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Account.RemoveAccount'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainResetWalletConfirmation}
            component={MainResetWalletConfirmationScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Wallet.Reset'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.TransferAccountQRInformation}
            component={TransferQRInformationScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.TransferInformation.TransferAccount'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.TransferAccountQRDisplay}
            component={TransferQRDisplayScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.TransferInformation.TransferAccount'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.TransferAccountSuccess}
            component={TransferSuccessScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.TransferAgeRestriction}
            component={TransferAgeRestrictionScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ServiceLogin}
            component={ServiceLoginScreen}
            initialParams={pairingInitialParams}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainPrivacyPolicy}
            component={MainPrivacyPolicyScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.Screens.PrivacyInformation'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.ForgetAllPairings}
            component={ForgetAllPairingsScreen}
            options={() => ({
              headerShown: true,
              title: t('BCSC.ForgetAllPairings.ScreenTitle'),
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainDeveloper}
            component={Developer}
            options={() => ({
              title: t('Developer.Title'),
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.AccountRenewalInformation}
            component={AccountRenewalInformationScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.AccountRenewalFirstWarning}
            component={AccountRenewalFirstWarningScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.AccountRenewalFinalWarning}
            component={AccountRenewalFinalWarningScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          {/* Registered only until the user is verified. Saving the credential record is this screen's whole job,
              and on that change this stack remounts under BCSCIdTokenProvider and inherits its own
              navigation state, this screen focused. With the route gone, React Navigation drops it from
              that state (falling back to initialRouteName if nothing else is left) instead of stranding
              the user on a Continue with nothing left to do. Keyed on the record, not isDeviceVerifiedByIas:
              that turns true once tokens arrive, before the user can open this screen. */}
          {isVerified ? null : (
            <Stack.Screen
              name={BCSCScreens.VerificationSuccess}
              component={VerificationSuccessScreen}
              options={() => ({
                headerShown: true,
              })}
            />
          )}
          {isVerified ? (
            <Stack.Screen
              name={BCSCScreens.AlreadyVerifiedSuccess}
              component={AlreadyVerifiedSuccessScreen}
              options={() => ({
                headerShown: true,
              })}
            />
          ) : null}
          <Stack.Screen
            name={BCSCScreens.ReverifyAccount}
            component={ReverifyAccountScreen}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainVerifyPrompt}
            component={VerifyPromptScreenNoSkip}
            options={() => ({
              headerShown: true,
            })}
          />
          <Stack.Screen
            name={BCSCScreens.MainCancelledReview}
            component={CancelledReview}
            options={() => ({
              headerShown: true,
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
              headerRight: createFloatingHelpMenuButton({ webViewScreen: BCSCScreens.MainWebView }),
            }}
          />

          <Stack.Screen
            name={BCSCModals.DeviceInvalidated}
            component={DeviceInvalidated}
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

          <Stack.Screen
            name={BCSCModals.TermsOfUseUpdated}
            component={TermsOfUseUpdated}
            options={{
              ...getDefaultModalOptions(t('BCSC.Title')),
              gestureEnabled: false,
            }}
          />
        </Stack.Navigator>
      </BifoldScope>
    </StackCard>
  )
}

export default MainStack
