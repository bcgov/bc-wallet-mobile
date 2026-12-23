import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { Screens, Stacks } from '@bifold/core'
import { NavigatorScreenParams } from '@react-navigation/native'
import { EvidenceType } from 'react-native-bcsc-core'
import { DeviceAuthorizationError } from '../features/verify/deviceAuthorizationError'
import { BCSCReason } from '../utils/id-token'
import { FormattedServicePeriod } from '../utils/service-hours-formatter'

export enum BCSCStacks {
  Onboarding = 'BCSCOnboardingStack',
  Auth = 'BCSCAuthStack',
  Verify = 'BCSCVerifyStack',
  Tab = 'BCSCTabStack',
  Main = 'BCSCMainStack',
}

export enum BCSCModals {
  InternetDisconnected = 'BCSCNoInternet',
  MandatoryUpdate = 'BCSCMandatoryUpdate',
  ClockSkew = 'BCSCClockSkew',
  DeviceInvalidated = 'BCSCDeviceInvalidated',
  ServiceOutage = 'BCSCServiceOutage',
  TermsOfUseUpdated = 'BCSCTermsOfUseUpdated',
  VerificationSessionExpired = 'BCSCVerificationSessionExpired',
}

/**
 * Params for the {@link BCSCModals.ServiceOutage} route, registered identically in every stack
 * that can reach it (MainStack, VerifyStack, AuthStack, OnboardingStack). Shared as a named type
 * so a screen used across more than one of those stacks (e.g. VerifyPromptScreen) can type its
 * `navigation.navigate(BCSCModals.ServiceOutage, ...)` call against a single source of truth.
 */
export type ServiceOutageParams = {
  statusMessage?: string
  contactLink?: string
}

/**
 * BCSC Screens enum
 *
 * Note: These values are attempting to align with V3 screen names where possible.
 * Due to react-navigation requirements, some screen names are prefixed with their stack name (e.g. BCSCOnboardingStack) to ensure uniqueness across the app.
 * This is resolved later using `getBaseScreenName` when we pass the screen name view event to Snowplow analytics.
 */
export enum BCSCScreens {
  Home = 'Home',
  Services = 'Service List',
  Wallet = 'Wallet',
  ForgetAllPairings = 'Forget All Pairings',
  IdentitySelection = 'New Setup ID Confirmation',
  SerialInstructions = 'Scan Card Instructions',
  ManualSerial = 'Manual Card Entry',
  ScanSerial = 'Scan Card',
  EnterBirthdate = 'Birthdate',
  VerificationCardError = 'Card Status Error',
  CardScanningError = 'Card Scanning Error',
  UnknownCardType = 'Unknown Card Type',
  DeviceAuthorizationError = 'Card Authorization Error',
  BirthdateLockout = 'Too Many Add Attempts',
  EnterEmail = 'Email Entry',
  EmailConfirmation = 'Email Verification',
  EmailVerified = 'Email Verified',
  VerificationMethodSelection = 'Verify Options',
  VerifyInPerson = 'Verify In Person Instruction',
  PhotoInstructions = 'Selfie Photo Tips',
  TakePhoto = 'Selfie Photo Capture',
  PhotoReview = 'Selfie Photo Confirmation',
  VideoInstructions = 'Selfie Video Tips',
  TakeVideo = 'Selfie Video Capture',
  VideoReview = 'Selfie Video Confirmation',
  VideoTooLong = 'Selfie Video Too Long',
  VideoExpired = 'Selfie Video Expired',
  PendingReview = 'Send Video Check Status',
  CancelledReview = 'BCSCCancelledReview', // FIXME (MD): Not sure which V3 screen this maps to...
  EvidenceUploading = 'Send Video Uploading',
  SuccessfullySent = 'Send Video Received Request Confirmation',
  VerificationSuccess = 'Setup Complete',
  AlreadyVerifiedSuccess = 'Already Verified',
  ManualPairingCode = 'Login Device Pairing',
  PairingConfirmation = 'Login Complete with Paired Device',
  AdditionalIdentificationRequired = 'Photo ID Required',
  DualIdentificationRequired = 'BCSCDualIdentificationRequired', // FIXME (MD): Not sure which V3 screen this maps to...
  IDPhotoInformation = 'ID Photo Instructions',
  Contacts = 'Contacts',
  WhatAreContacts = 'What are Contacts',
  ContactDetails = 'Contact Details',
  EditContactName = 'Edit Contact Name',
  ContactJSONDetails = 'Contact JSON Details',
  ContactChat = 'Contact Chat',
  RemoveContact = 'Remove Contact',
  CredentialJSONDetails = 'Credential JSON Details',
  /**
   * FIXME (MD): EvidenceTypeList screen in V4 maps to multiple screens in V3 https://github.com/bcgov/bc-wallet-mobile/issues/3409
   *
   * Screens:
   * Secondary ID Options for Non-BCSC
   * Secondary ID for Non-Photo BC Services Card
   * Foundation Photo ID Options for Non-Photo BCSC
   * Foundation ID Options for Non-BCSC
   * Foundation Non-Photo ID Options for Non-Photo BCSC
   */
  EvidenceTypeList = 'BCSCEvidenceTypeList',
  EvidenceCapture = 'Document Photo Capture',
  EvidenceIDCollection = 'Secondary ID Document Data Entry',
  StartCall = 'Video Verify Call Now Progress',
  CallBusyOrClosed = 'Video Verify Closed',
  LiveCall = 'Video Call: In-Call',
  VerifyNotComplete = 'Video Verify Incomplete',
  ResidentialAddress = 'Address Entry',
  MainRemoveAccountConfirmation = `${BCSCStacks.Main} Reset App Warning`,
  MainResetWalletConfirmation = `${BCSCStacks.Main} Reset Wallet Warning`,
  VerifyRemoveAccountConfirmation = `${BCSCStacks.Verify} Reset App Warning`,
  OnboardingRemoveAccountConfirmation = `${BCSCStacks.Onboarding} Reset App Warning`,
  AuthRemoveAccountConfirmation = `${BCSCStacks.Auth} Reset App Warning`,
  TransferAccountInstructions = 'QR Get Instructions',
  TransferAccountQRDisplay = 'QR Code Display',
  TransferAccountQRScan = 'Scan QR Code',
  TransferAccountQRInformation = 'QR Get Overview',
  TransferAccountSuccess = 'QR Code Scan Complete',
  TransferScanLockout = 'QR Scan Lockout',
  ServiceLogin = 'Login Request',
  ServiceNotice = 'Service Notice',
  EditNickname = 'Change Account Nickname',
  AccountDetails = 'Account Details',
  AccountSetup = 'Start Setup',
  OnboardingSettings = `${BCSCStacks.Onboarding} In App Settings`,
  OnboardingSetupTypes = 'Setup Options',
  OnboardingIntro = 'Intro',
  OnboardingPrivacyPolicy = `${BCSCStacks.Onboarding} Privacy Information`,
  OnboardingPrivacyInformation = `${BCSCStacks.Onboarding} Settings Privacy Information`,
  OnboardingTermsOfUse = 'Terms of Use Screen',
  OnboardingNotifications = 'Notification Prep',
  OnboardingSecureApp = 'App Security Options',
  OnboardingCreatePIN = 'Choose PIN',
  OnboardingOptInAnalytics = 'Analytics Opt In', // NOTE: New V4 screen, not in V3
  OnboardingWebView = `${BCSCStacks.Onboarding} Web view`,
  OnboardingDeveloper = `${BCSCStacks.Onboarding} Developer`,
  VerifyPrompt = `${BCSCStacks.Verify} Verify Prompt`,
  MainVerifyPrompt = `${BCSCStacks.Main} Verify Prompt`,
  MainCancelledReview = `${BCSCStacks.Main} Cancelled Review`,
  MainLoading = `${BCSCStacks.Main} Loading`,
  MainSettings = `${BCSCStacks.Main} In App Settings`,
  MainWebView = `${BCSCStacks.Main} Web view`,
  MainPrivacyPolicy = `${BCSCStacks.Main} Privacy Information`,
  MainDeveloper = `${BCSCStacks.Main} Developer`,
  MainAutoLock = 'BCSCMainAutoLock',
  ProofRequestExpiry = 'BCSCProofRequestExpiry',
  ConfigureMediator = 'BCSCConfigureMediator',
  MainNotificationSettings = 'BCSCMainNotificationSettings',
  MainAppSecurity = `${BCSCStacks.Main} App Security Setting`,
  MainChangePIN = `${BCSCStacks.Main} Change PIN`,
  VerifySettings = `${BCSCStacks.Verify} In App Settings`,
  VerifyWebView = `${BCSCStacks.Verify} Web view`,
  VerifyAutoLock = 'BCSCVerifyAutoLock',
  VerifyNotificationSettings = 'BCSCVerifyNotificationSettings',
  VerifyAppSecurity = `${BCSCStacks.Verify} App Security Setting`,
  VerifyPrivacyPolicy = `${BCSCStacks.Verify} Privacy Information`,
  VerifyDeveloper = `${BCSCStacks.Verify} Developer`,
  VerifyChangePIN = `${BCSCStacks.Verify} Change PIN`,
  TransferAgeRestriction = 'BCSCTransferAgeRestriction',
  ReverifyAccount = 'BCSCReverifyAccount',
  AccountRenewalInformation = 'Renewal ID requirements',
  AccountRenewalFirstWarning = 'Renewal Instructions',
  AccountRenewalFinalWarning = 'Renewal Warning',
  SessionRecovery = 'Session Recovery',
  AuthIntro = 'Auth Intro',
  AccountLanding = 'Account Landing',
  EnterPIN = 'Enter/Verify PIN',
  DeviceAuthInfo = 'Device Authentication Prep',
  Lockout = 'Too many PIN attempts',
  DeviceAuthAppReset = 'App Reset for Security',
  AuthSettings = `${BCSCStacks.Auth} In App Settings`,
  AuthWebView = `${BCSCStacks.Auth} Web view`,
  AuthPrivacyPolicy = `${BCSCStacks.Auth} Privacy Information`,
  AuthDeveloper = `${BCSCStacks.Auth} Developer`,
  ConnectionLoading = 'BCSCConnectionLoading',
  QRCore = 'QRCore',
  RootLoading = 'Loading',
}

export enum BCSCQRCoreScreens {
  Scanner = 'Scanner',
  Display = 'Display',
  PairingCode = 'PairingCode',
  AccountNotVerified = 'AccountNotVerified',
}

/**
 * The one route of Bifold's proof-request stack that BCSC reaches: the credential picker that
 * Bifold's ProofRequest opens from a card's "Change credential" link. Bifold doesn't export the
 * stack's param type, so this mirrors the picker's entry.
 */
export type BifoldProofRequestsStackParams = {
  [Screens.ProofChangeCredential]: {
    selectedCred: string
    altCredentials: string[]
    proofId: string
    onCredChange: (credentialId: string) => void
  }
}

export type BCSCQRCoreTabParams = {
  [BCSCQRCoreScreens.Scanner]: undefined
  [BCSCQRCoreScreens.Display]: undefined
  [BCSCQRCoreScreens.PairingCode]: { pairingCode?: string } | undefined
  [BCSCQRCoreScreens.AccountNotVerified]: undefined
}

export type BCSCOnboardingStackParams = {
  [BCSCScreens.OnboardingSettings]: undefined
  [BCSCScreens.OnboardingWebView]: { url: string; title: string }
  [BCSCScreens.OnboardingSetupTypes]: undefined
  [BCSCScreens.OnboardingIntro]: undefined
  [BCSCScreens.OnboardingPrivacyPolicy]: undefined
  [BCSCScreens.OnboardingPrivacyInformation]: undefined
  [BCSCScreens.OnboardingTermsOfUse]: undefined
  [BCSCScreens.OnboardingNotifications]: undefined
  [BCSCScreens.OnboardingSecureApp]: undefined
  [BCSCScreens.OnboardingCreatePIN]: undefined
  [BCSCScreens.OnboardingOptInAnalytics]: undefined
  [BCSCScreens.OnboardingDeveloper]: undefined
  [BCSCScreens.OnboardingRemoveAccountConfirmation]: undefined

  [BCSCModals.InternetDisconnected]: undefined
  [BCSCModals.MandatoryUpdate]: undefined
  [BCSCModals.ClockSkew]: undefined
  // VerificationSessionExpired is intentionally NOT registered in the Onboarding stack — it is the
  // post-reset destination, and an overlapping route name would let React Navigation preserve the
  // modal across the stack swap so it never dismisses. See issue #4050.
  [BCSCModals.ServiceOutage]: ServiceOutageParams
}

export type BCSCVerifyStackParams = {
  [BCSCScreens.VerifyPrompt]: undefined
  [BCSCScreens.AccountSetup]: undefined
  [BCSCScreens.SessionRecovery]: undefined
  [BCSCScreens.VerifyWebView]: { url: string; title: string }
  [BCSCScreens.IdentitySelection]: undefined
  [BCSCScreens.SerialInstructions]: undefined
  [BCSCScreens.ManualSerial]: undefined
  [BCSCScreens.ScanSerial]: undefined
  [BCSCScreens.EnterBirthdate]: undefined
  [BCSCScreens.VerificationCardError]: { errorType: DeviceAuthorizationError; serial?: string; birthdate?: string }
  [BCSCScreens.CardScanningError]: undefined
  [BCSCScreens.UnknownCardType]: undefined
  [BCSCScreens.DeviceAuthorizationError]: { errorType: DeviceAuthorizationError }
  [BCSCScreens.BirthdateLockout]: undefined
  [BCSCScreens.EnterEmail]: { cardProcess: CardProcess }
  [BCSCScreens.EmailConfirmation]: { emailAddressId: string }
  [BCSCScreens.EmailVerified]: undefined
  [BCSCScreens.VerificationMethodSelection]: undefined
  [BCSCScreens.VerifyInPerson]: undefined
  [BCSCScreens.PhotoInstructions]: { forLiveCall: boolean }
  [BCSCScreens.TakePhoto]: {
    deviceSide: 'front' | 'back'
    cameraLabel: string
    cameraInstructions: string
    forLiveCall: boolean
  }
  [BCSCScreens.PhotoReview]: { photoPath: string; forLiveCall: boolean }
  [BCSCScreens.VideoInstructions]: undefined
  [BCSCScreens.TakeVideo]: undefined
  [BCSCScreens.VideoReview]: { videoPath: string; videoThumbnailPath: string }
  [BCSCScreens.VideoTooLong]: { videoLengthSeconds: number }
  [BCSCScreens.VideoExpired]: undefined
  [BCSCScreens.EvidenceUploading]: undefined
  [BCSCScreens.SuccessfullySent]: { avgTurnaroundTimeMessage?: string } | undefined
  [BCSCScreens.PendingReview]: undefined
  [BCSCScreens.CancelledReview]: { agentReason?: string }
  [BCSCScreens.VerificationSuccess]: undefined
  [BCSCScreens.AdditionalIdentificationRequired]: undefined
  [BCSCScreens.DualIdentificationRequired]: undefined
  [BCSCScreens.IDPhotoInformation]: { cardType: EvidenceType }
  [BCSCScreens.EvidenceTypeList]: { cardProcess: CardProcess; photoFilter?: 'photo' | 'nonPhoto' }
  [BCSCScreens.EvidenceCapture]: { cardType: EvidenceType }
  [BCSCScreens.EvidenceIDCollection]: { cardType: EvidenceType; documentNumber?: string }
  [BCSCScreens.StartCall]: undefined
  [BCSCScreens.CallBusyOrClosed]: { busy: boolean; formattedHours: FormattedServicePeriod[] }
  [BCSCScreens.LiveCall]: undefined
  [BCSCScreens.VerifyNotComplete]: undefined
  [BCSCScreens.ResidentialAddress]: undefined
  [BCSCScreens.VerifySettings]: undefined
  [BCSCScreens.VerifyPrivacyPolicy]: undefined
  [BCSCScreens.VerifyDeveloper]: undefined
  [BCSCScreens.VerifyAutoLock]: undefined
  [BCSCScreens.ProofRequestExpiry]: undefined
  [BCSCScreens.VerifyNotificationSettings]: undefined
  [BCSCScreens.VerifyAppSecurity]: undefined
  [BCSCScreens.VerifyChangePIN]: { isChangingExistingPIN?: boolean } | undefined
  [BCSCModals.InternetDisconnected]: undefined
  [BCSCModals.MandatoryUpdate]: undefined
  [BCSCModals.ClockSkew]: undefined
  [BCSCModals.VerificationSessionExpired]: undefined
  [BCSCModals.TermsOfUseUpdated]: undefined
  [BCSCModals.ServiceOutage]: ServiceOutageParams
  [BCSCScreens.TransferAccountInstructions]: undefined
  [BCSCScreens.TransferAccountQRScan]: undefined
  [BCSCScreens.VerifyRemoveAccountConfirmation]: undefined
}

export type BCSCTabStackParams = {
  [BCSCScreens.Home]: undefined
  [BCSCScreens.Services]: undefined
  [BCSCScreens.Wallet]: undefined
}

export type BCSCMainStackParams = {
  [BCSCStacks.Tab]: NavigatorScreenParams<BCSCTabStackParams>
  [BCSCScreens.MainWebView]: { url: string; title: string }
  [BCSCScreens.ServiceNotice]: undefined
  [BCSCScreens.ManualPairingCode]: undefined
  [BCSCScreens.PairingConfirmation]: { serviceName: string; serviceId: string; fromAppSwitch?: boolean }
  [BCSCScreens.MainRemoveAccountConfirmation]: undefined
  [BCSCScreens.MainResetWalletConfirmation]: undefined
  [BCSCScreens.TransferAccountQRDisplay]: undefined
  [BCSCScreens.TransferAccountSuccess]: undefined
  [BCSCScreens.TransferAccountQRInformation]: undefined
  [BCSCScreens.TransferScanLockout]: undefined
  [BCSCScreens.ServiceLogin]: {
    serviceClientId?: string
    serviceTitle?: string
    pairingCode?: string
    fromAppSwitch?: boolean
  }
  [BCSCScreens.MainSettings]: undefined
  [BCSCScreens.MainPrivacyPolicy]: undefined
  [BCSCScreens.ForgetAllPairings]: undefined
  [BCSCScreens.EditNickname]: undefined
  [BCSCScreens.AccountDetails]: undefined
  [BCSCScreens.MainDeveloper]: undefined
  [BCSCScreens.MainAutoLock]: undefined
  [BCSCScreens.ProofRequestExpiry]: undefined
  [BCSCScreens.ConfigureMediator]: { scannedMediatorUri?: string } | undefined
  [BCSCScreens.MainNotificationSettings]: undefined
  [BCSCScreens.MainAppSecurity]: undefined
  [BCSCScreens.MainChangePIN]: { isChangingExistingPIN?: boolean } | undefined
  [BCSCScreens.TransferAgeRestriction]: undefined
  [BCSCScreens.ReverifyAccount]: { isExpired: boolean }
  [BCSCScreens.AccountRenewalInformation]: undefined
  [BCSCScreens.AccountRenewalFirstWarning]: undefined
  [BCSCScreens.AccountRenewalFinalWarning]: undefined
  [BCSCScreens.Contacts]: undefined
  [BCSCScreens.WhatAreContacts]: undefined
  [BCSCScreens.ContactDetails]: { connectionId: string }
  [BCSCScreens.EditContactName]: { connectionId: string }
  [BCSCScreens.ContactJSONDetails]: { jsonBlob: string; title?: string }
  [BCSCScreens.ContactChat]: { connectionId: string }
  [BCSCScreens.RemoveContact]: { connectionId: string }

  // Bifold's AnonCreds credential detail screen reused inside BCSC's MainStack
  // so ListCredentials (rendered in the Wallet tab) can navigate to it.
  [Screens.CredentialDetails]: { credentialId: string }
  [BCSCScreens.CredentialJSONDetails]: { jsonBlob: string }

  // Bifold's proof-request stack, hosted so the credential picker opened from a proof request
  // ("Change credential") resolves here. BifoldNavigationAdapter forwards only the picker route.
  [Stacks.ProofRequestsStack]: NavigatorScreenParams<BifoldProofRequestsStackParams>

  [BCSCScreens.QRCore]: NavigatorScreenParams<BCSCQRCoreTabParams> | undefined
  [BCSCScreens.ConnectionLoading]: { oobRecordId?: string; credentialId?: string; proofId?: string }
  [BCSCScreens.VerificationSuccess]: undefined
  [BCSCScreens.AlreadyVerifiedSuccess]: undefined
  [BCSCScreens.MainCancelledReview]: { agentReason?: string }
  [BCSCScreens.MainVerifyPrompt]: undefined

  [BCSCModals.InternetDisconnected]: undefined
  [BCSCModals.MandatoryUpdate]: undefined
  [BCSCModals.ClockSkew]: undefined
  [BCSCModals.ServiceOutage]: ServiceOutageParams
  [BCSCModals.DeviceInvalidated]: { invalidationReason: BCSCReason }
  [BCSCModals.TermsOfUseUpdated]: undefined
}

export type BCSCAuthStackParams = {
  [BCSCScreens.PairingConfirmation]: { serviceName: string; serviceId: string; fromAppSwitch?: boolean }
  [BCSCScreens.EditNickname]: undefined
  [BCSCScreens.AuthIntro]: undefined
  [BCSCScreens.AccountLanding]: undefined
  [BCSCScreens.EnterPIN]: undefined
  [BCSCScreens.DeviceAuthInfo]: undefined
  [BCSCScreens.Lockout]: undefined
  [BCSCScreens.AuthRemoveAccountConfirmation]: undefined
  [BCSCScreens.DeviceAuthAppReset]: undefined
  [BCSCScreens.AuthSettings]: undefined
  [BCSCScreens.AuthWebView]: { url: string; title: string }
  [BCSCScreens.ServiceNotice]: undefined
  [BCSCScreens.AuthPrivacyPolicy]: undefined
  [BCSCScreens.AuthDeveloper]: undefined

  [BCSCModals.InternetDisconnected]: undefined
  [BCSCModals.MandatoryUpdate]: undefined
  [BCSCModals.ClockSkew]: undefined
  [BCSCModals.ServiceOutage]: ServiceOutageParams
}

/**
 * Routes of the root navigator: the startup loading screen and one nested stack per phase of the app.
 * RootStack registers exactly one of them at a time, chosen by the store.
 */
export type BCSCRootStackParams = {
  [BCSCScreens.RootLoading]: undefined
  [BCSCStacks.Onboarding]: NavigatorScreenParams<BCSCOnboardingStackParams>
  [BCSCStacks.Auth]: NavigatorScreenParams<BCSCAuthStackParams>
  [BCSCStacks.Verify]: NavigatorScreenParams<BCSCVerifyStackParams>
  [BCSCStacks.Main]: NavigatorScreenParams<BCSCMainStackParams>
}
