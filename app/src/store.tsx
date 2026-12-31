import type { SecurityMethod } from '@/bcsc-theme/state/app-security/security-method'
import { Mode, VerificationRequestStatus } from '@/constants'
import {
  reducer as bifoldReducer,
  State as BifoldState,
  defaultState,
  LocalStorageKeys,
  mergeReducers,
  PersistentStorage,
  ReducerAction,
} from '@bifold/core'
import { getInitialEnvironment, IASEnvironment, isProductionBundle } from '@utils/environment'
import { EvidenceMetadata, PhotoMetadata } from 'react-native-bcsc-core'
import Config from 'react-native-config'
import { getBuildNumber, getVersion } from 'react-native-device-info'
import { DeviceVerificationOption } from './bcsc-theme/api/hooks/useAuthorizationApi'
import { VerificationPrompt, VerificationStatusResponseData } from './bcsc-theme/api/hooks/useEvidenceApi'
import type { CardProcess } from './bcsc-theme/state/card-info/card-process'
import type { RateLimitedAction } from './bcsc-theme/state/rate-limit/rate-limit'
import { BCSCBanner } from './bcsc-theme/types/banners'
import { ProvinceCode } from './bcsc-theme/utils/address-utils'
import {
  interpretVerificationStatus,
  isDecidedVerificationStatus,
  UNKNOWN_VERIFICATION_STATUS,
} from './bcsc-theme/utils/verification-status'
import { AppBuild, isAppBuildEqual, toAppBuild } from './utils/app-build'
import { appLogger } from './utils/logger'

export type RemoteDebuggingState = {
  enabledAt?: Date
  sessionId?: number
}

export interface Developer {
  /** @deprecated Read and write through `useDeveloperSettings` (`selectEnvironment` outside React). */
  environment: IASEnvironment
  /** @deprecated Read and write through `useDeveloperSettings` (`selectRemoteLoggingSessionId` outside React). */
  remoteDebugging: RemoteDebuggingState
  /** @deprecated Read and write through `useDeveloperSettings` (`selectProxyEnabled` outside React). */
  enableProxy: boolean
  /** @deprecated Read and write through `useDeveloperSettings` (`selectAppToAppPersonFlowEnabled` outside React). */
  enableAppToAppPersonFlow: boolean
}

export interface DismissPersonCredentialOffer {
  personCredentialOfferDismissed: boolean
}

// This is a misnomer, it's actually just account data that is used to determine if an account has been updated outside of the app (agent, websites, etc.)
export interface CredentialMetadata {
  fullName: string
  /** Absent in details saved before the field existed */
  bcscEvent?: string
  bcscReason: string
  deviceCount: number
  deviceLimit: number
  cardType: string
  lastUpdated: number // THIS IS THE bcsc_status_date from the token response
}

// A key that is absent equals one set to undefined, as in details saved before bcscEvent existed
const isSameCredentialMetadata = (a: CredentialMetadata | undefined, b: CredentialMetadata | undefined): boolean => {
  if (!a || !b) {
    return a === b
  }

  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof CredentialMetadata>
  return [...keys].every((key) => a[key] === b[key])
}

export interface BCSCAlertEvent {
  event: string
  reason: string
}

export type DismissedBanners = Partial<Record<BCSCBanner, { dismissedAt: number }>>

/**
 * Collection of metadata needed when a user is registering for the application
 * using non-bcsc identification cards. ie: drivers license + birth certificate etc...
 * These properties are then sent to IAS to authorize the user's device.
 */
export interface NonBCSCUserMetadata {
  name?: {
    first: string
    last: string
    middle?: string
  }
  address?: {
    streetAddress: string
    streetAddress2?: string
    postalCode: string
    city: string
    province: ProvinceCode
    country: 'CA' // currently we only support Canada
  }
}

/**
 * The residential address form as the user last left it, kept in memory for the signed-in session
 * so a trip back through the verify flow brings their unsaved input back. Partial, untrimmed
 * and unvalidated: it is never sent anywhere and never written to native storage, so it is dropped
 * with the rest of the secure state on lock, logout or a verification reset, and a write that lands
 * after such a clear is refused (see the reducer). Only a submitted address
 * (`NonBCSCUserMetadata.address`) outlives the session.
 */
export interface ResidentialAddressDraft {
  streetAddress: string
  streetAddress2: string
  city: string
  province: ProvinceCode | null
  postalCode: string
}

export interface BCSCState {
  appBuildHistory: AppBuild[]
  // The build last registered with IAS, set after a successful registration PUT
  registeredBuild?: AppBuild
  /** @deprecated Read through `useAccount` (`selectAccount` outside React) instead. */
  hasAccount: boolean
  /** @deprecated Read through `useAccount` (`selectAccount` outside React) instead. */
  selectedNickname?: string
  prompts?: VerificationPrompt[]
  videoDuration?: number
  // Actually a PhotoMetadata (set only by PhotoReviewScreen.tsx via getPhotoMetadata), which is
  // a structural superset of VerificationPhotoUploadPayload (adds file_path). Typed as
  // PhotoMetadata so callers can read file_path (the permanent on-disk path) directly.
  photoMetadata?: PhotoMetadata
  photoPath?: string
  videoPath?: string
  videoThumbnailPath?: string
  /** @deprecated Read and write through `useOnboarding` (`selectOnboarding` outside React). */
  analyticsOptIn: boolean
  accountSetupType?: AccountSetupType
  hasDismissedThirdPartyKeyboardAlert?: boolean
  hasDismissedDeviceAuthInfo?: boolean
  credentialMetadata?: CredentialMetadata
  /** @deprecated Read and write through `useOnboarding` (`selectOnboarding` outside React). */
  hasSeenOnboardingIntro?: boolean
  /** @deprecated Read and write through `useOnboarding` (`selectOnboarding` outside React). */
  acceptedTermsOfUseVersion?: string
  installId?: string // Unique identifier for this app install (not a per-report id); preserved across CLEAR_BCSC
  /**
   * ISO timestamp of the last automatic key-rotation attempt (success or failure), used to
   * throttle retries — see KeyRotationSystemCheck. Not PII.
   *
   * @deprecated Read and write through `useKeyRotation` (`selectKeyRotation` outside React).
   */
  lastKeyRotationAttemptAt?: string
  /** ISO time each rate-limited action may be retried, from the server's Retry-After. Not PII. */
  rateLimitRetryAt?: Partial<Record<RateLimitedAction, string>>
  /**
   * The user's answer to the post-onboarding "verify your account now?" prompt, persisted so the
   * choice survives an app restart:
   * - `undefined` — not answered yet (fresh install, or after a factory reset). RootStack shows the
   *   prompt.
   * - `false` — the user chose to verify at the prompt, or upgraded from v3 (which offered no skip): a
   *   first-time verifier.
   * - `true` — the user chose to skip, OR verification completed.
   *
   * Only the prompt answers it: starting verification later from Home leaves it alone, so it still tells
   * a first-time verifier from one who skipped. Whether a launch resumes verification is
   * `verificationStarted`, not this. Set `true` when verification completes (see useVerificationResponseViewModel.handleAccountSetup) and
   * reset to `undefined` by CLEAR_BCSC. Intentionally on plain (AsyncStorage) state, not secure state, so
   * an app uninstall clears it — iOS Keychain-backed secure state would survive a reinstall.
   */
  verificationSkipped?: boolean
  /**
   * Whether the user has entered identity verification (the prompt's Continue, a Home card, a renewal, a
   * restart) and not finished it, whether or not they skipped the prompt first. RootStack resumes a
   * started, unfinished verification at its last incomplete step on every launch. Cleared when
   * verification completes (see useVerificationResponseViewModel.handleAccountSetup) and by CLEAR_BCSC. Plain state for the same reason as
   * `verificationSkipped`.
   */
  verificationStarted?: boolean

  /**
   * Dismissed banners, keyed by BCSCBanner id.
   * The value is the timestamp of when the user dismissed it.
   */
  dismissedBanners?: DismissedBanners
}

/**
 * Secure state containing PII and sensitive data.
 *
 * To support rollback and migration from v3, this state mirrors v3 native storage
 * - This state is persisted to native secure storage (not AsyncStorage)
 * - Hydrated at unlock
 * - Cleared on account removal / logout
 */
export interface BCSCSecureState {
  /** Whether secure state has been loaded from native storage */
  isHydrated: boolean

  /**
   * The device holds a credential record, active or not.
   * @deprecated Read and write through `useBCSCCredential` (`selectBCSCCredential` outside React) instead.
   */
  hasCredentialRecord: boolean
  /**
   * The record read at unlock says cancelled or expired; later expiry is saved with the account details.
   * @deprecated Read and write through `useBCSCCredential` (`selectBCSCCredential` outside React) instead.
   */
  credentialDeactivated: boolean
  /** The user is in the verify flow this session */
  inVerifyFlow: boolean

  /** OAuth refresh token for API authentication */
  refreshToken?: string
  /** Registration access token for DCR updates */
  registrationAccessToken?: string
  /** Access token (largely unused from storage or state) */
  accessToken?: string

  /**
   * Device code from authorization server
   * @deprecated Read and write through `useDeviceCodes` (`selectDeviceCodes` outside React) instead.
   */
  deviceCode?: string
  /**
   * User code for device authorization
   * @deprecated Read and write through `useDeviceCodes` (`selectDeviceCodes` outside React) instead.
   */
  userCode?: string
  /**
   * Expiration time for device code
   * @deprecated Read and write through `useDeviceCodes` (`selectDeviceCodes` outside React) instead.
   */
  deviceCodeExpiresAt?: Date
  /**
   * Identification process type (e.g., 'IDIM L3 Remote BCSC Photo Identity Verification')
   * @deprecated Read and write through `useCardInfo` (`selectCardInfo` outside React) instead.
   */
  cardProcess?: CardProcess
  /**
   * User's birthdate from BC Services Card - used during verification
   * @deprecated Read and write through `useCardInfo` (`selectCardInfo` outside React) instead.
   */
  birthdate?: Date
  /**
   * BC Services Card serial number
   * @deprecated Read and write through `useCardInfo` (`selectCardInfo` outside React) instead.
   */
  serial?: string
  /**
   * Whether user's email has been verified
   * @deprecated Read and write through `useAccountFlags` (`selectAccountFlags` outside React) instead.
   */
  isEmailVerified?: boolean
  /**
   * Verification request ID for evidence upload
   * @deprecated Read through `useVerificationRequest` (or `selectVerificationRequest` outside React) instead.
   */
  verificationRequestId?: string
  /**
   * SHA hash for verification request
   * @deprecated Read through `useVerificationRequest` (or `selectVerificationRequest` outside React) instead.
   */
  verificationRequestSha?: string
  /**
   * Status of a submitted verification request, as last reported by the server
   * @deprecated Read through `useVerificationRequest` (or `selectVerificationRequest` outside React) instead.
   */
  verificationRequestStatus?: VerificationRequestStatus
  /**
   * Optional message accompanying a cancelled verification request
   * @deprecated Read through `useVerificationRequest` (or `selectVerificationRequest` outside React) instead.
   */
  verificationRequestStatusMessage?: string
  /**
   * Available verification options from authorization request
   * @deprecated Read through `useVerificationRequest` (or `selectVerificationRequest` outside React) instead.
   */
  verificationOptions?: DeviceVerificationOption[]

  /**
   * Metadata for users verifying with non-BCSC cards (name, address)
   * @deprecated Read and write through `useNonBCSCIdentity` (`selectNonBCSCIdentity` outside React) instead.
   */
  userMetadata?: NonBCSCUserMetadata
  /**
   * In memory only: the address form as the user left it this session (see ResidentialAddressDraft)
   * @deprecated Read and write through `useNonBCSCIdentity` (`selectNonBCSCIdentity` outside React) instead.
   */
  residentialAddressDraft?: ResidentialAddressDraft

  /**
   * Whether user chose to skip email verification
   * @deprecated Read and write through `useAccountFlags` (`selectAccountFlags` outside React) instead.
   */
  userSkippedEmailVerification?: boolean
  /**
   * User's email address (if entered but not yet verified)
   * @deprecated Read and write through `useAccountFlags` (`selectAccountFlags` outside React) instead.
   */
  emailAddress?: string
  /**
   * Whether user has submitted a verification video
   * @deprecated Read and write through `useAccountFlags` (`selectAccountFlags` outside React) instead.
   */
  userSubmittedVerificationVideo?: boolean
  /** Timestamp of when the verification video upload process completed successfully */
  verificationVideoSubmittedAt?: Date

  /**
   * Additional evidence data for non-BCSC verification
   * @deprecated Read and write through `useEvidence` (`selectAdditionalEvidence` outside React) instead.
   */
  additionalEvidenceData: EvidenceMetadata[] // initialized as an empty array to prevent ?.length usage

  /**
   * Array of bookmarked/saved service client_ref_id strings
   * @deprecated Read through `useSavedServices` instead. Moves to `bcsc.savedServices` once saved services leave bcsc-core.
   */
  savedServices: string[]

  /**
   * PBKDF2 hash of PIN used for Askar wallet encryption
   * @deprecated Read and write through `useAppSecurity` (`selectAppSecurity` outside React) instead.
   */
  walletKey?: string
  /**
   * How the app unlocks (PIN or device auth), mirrored from the native account record so screens
   * can read it on their first render. Hydrated at unlock; updated when the user switches method.
   * @deprecated Read and write through `useAppSecurity` (`selectAppSecurity` outside React) instead.
   */
  securityMethod?: SecurityMethod

  /**
   * Set during hydration when a native account record exists but its tokens file is
   * unreadable/corrupt — i.e. neither a refresh nor a registration token survived
   */
  sessionRecoveryRequired?: boolean
}

/** Initial secure state - unhydrated with no data */
export const initialBCSCSecureState: BCSCSecureState = {
  isHydrated: false,
  additionalEvidenceData: [], // initialized as an empty array to prevent ?.length usage
  /**
   * @deprecated Read through `useSavedServices` instead. Moves to `bcsc.savedServices` once saved services leave bcsc-core.
   */
  savedServices: [],
  hasCredentialRecord: false,
  credentialDeactivated: false,
  inVerifyFlow: false,
}

export enum AccountSetupType {
  AddAccount = 'AddAccount',
  TransferAccount = 'TransferAccount',
}

export interface BCState extends BifoldState {
  developer: Developer
  dismissPersonCredentialOffer: DismissPersonCredentialOffer
  bcsc: BCSCState
  bcscSecure: BCSCSecureState
  mode: Mode
}

enum DeveloperDispatchAction {
  UPDATE_ENVIRONMENT = 'developer/updateEnvironment',
  TOGGLE_PROXY = 'developer/toggleProxy',
  TOGGLE_APP_TO_APP_PERSON_FLOW = 'developer/toggleAppToAppPersonFlow',
}

enum DismissPersonCredentialOfferDispatchAction {
  PERSON_CREDENTIAL_OFFER_DISMISSED = 'dismissPersonCredentialOffer/personCredentialOfferDismissed',
}

enum RemoteDebuggingDispatchAction {
  REMOTE_DEBUGGING_STATUS_UPDATE = 'remoteDebugging/enable',
}

enum BCSCDispatchAction {
  SET_REGISTERED_BUILD = 'bcsc/setRegisteredBuild',
  UPDATE_NICKNAME = 'bcsc/updateNickname',
  UPDATE_VIDEO_PROMPTS = 'bcsc/updateVideoPrompts',
  SAVE_PHOTO = 'bcsc/savePhoto',
  SAVE_VIDEO = 'bcsc/saveVideo',
  SAVE_VIDEO_THUMBNAIL = 'bcsc/saveVideoThumbnail',
  ADD_SAVED_SERVICE = 'bcsc/addSavedService',
  REMOVE_SAVED_SERVICE = 'bcsc/removeSavedService',
  CLEAR_BCSC = 'bcsc/clearBCSC',
  DISMISS_BANNER = 'bcsc/dismissBanner',
  RESET_SEND_VIDEO = 'bcsc/clearPhotoAndVideo',
  UPDATE_ANALYTICS_OPT_IN = 'bcsc/updateAnalyticsOptIn',
  UPDATE_CREDENTIAL_METADATA = 'bcsc/updateCredentialMetadata',
  REPLACE_CREDENTIAL_METADATA_IF_UNCHANGED = 'bcsc/replaceCredentialMetadataIfUnchanged',
  UPDATE_ACCEPTED_TERMS_OF_USE_VERSION = 'bcsc/updateAcceptedTermsOfUseVersion',
  HYDRATE_SECURE_STATE = 'bcsc/hydrateSecureState',
  CLEAR_SECURE_STATE = 'bcsc/clearSecureState',
  SUCCESSFUL_AUTH = 'bcsc/successfulAuth',
  SET_HAS_ACCOUNT = 'bcsc/setHasAccount',
  UPDATE_SECURE_SERIAL = 'bcsc/updateSecureSerial',
  UPDATE_SECURE_BIRTHDATE = 'bcsc/updateSecureBirthdate',
  UPDATE_SECURE_EMAIL = 'bcsc/updateSecureEmail',
  UPDATE_SECURE_DEVICE_CODE = 'bcsc/updateSecureDeviceCode',
  UPDATE_SECURE_USER_CODE = 'bcsc/updateSecureUserCode',
  UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT = 'bcsc/updateSecureDeviceCodeExpiresAt',
  UPDATE_SECURE_CARD_PROCESS = 'bcsc/updateSecureCardProcess',
  UPDATE_SECURE_USER_METADATA = 'bcsc/updateSecureUserMetadata',
  UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT = 'bcsc/updateSecureResidentialAddressDraft',
  UPDATE_SECURE_REFRESH_TOKEN = 'bcsc/updateSecureRefreshToken',
  UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN = 'bcsc/updateSecureRegistrationAccessToken',
  UPDATE_SECURE_ACCESS_TOKEN = 'bcsc/updateSecureAccessToken',
  UPDATE_SECURE_IS_EMAIL_VERIFIED = 'bcsc/updateSecureIsEmailVerified',
  UPDATE_SECURE_USER_SKIPPED_EMAIL_VERIFICATION = 'bcsc/updateSecureUserSkippedEmailVerification',
  UPDATE_SECURE_EMAIL_ADDRESS = 'bcsc/updateSecureEmailAddress',
  UPDATE_SECURE_USER_SUBMITTED_VERIFICATION_VIDEO = 'bcsc/updateSecureUserSubmittedVerificationVideo',
  UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT = 'bcsc/updateSecureVerificationVideoSubmittedAt',
  UPDATE_SECURE_VERIFICATION_REQUEST_ID = 'bcsc/updateSecureVerificationRequestId',
  UPDATE_SECURE_VERIFICATION_REQUEST_SHA = 'bcsc/updateSecureVerificationRequestSha',
  UPDATE_SECURE_VERIFICATION_REQUEST_STATUS = 'bcsc/updateSecureVerificationRequestStatus',
  UPDATE_SECURE_VERIFICATION_REQUEST_STATUS_MESSAGE = 'bcsc/updateSecureVerificationRequestStatusMessage',
  VERIFICATION_STATUS_RECEIVED = 'bcsc/verificationStatusReceived',
  UPDATE_SECURE_VERIFICATION_OPTIONS = 'bcsc/updateSecureVerificationOptions',
  CREDENTIAL_RECORD_SAVED = 'bcsc/credentialRecordSaved',
  UPDATE_SECURE_IN_VERIFY_FLOW = 'bcsc/updateSecureInVerifyFlow', // controls whether the VerifyStack or the MainStack are displayed
  UPDATE_SECURE_WALLET_KEY = 'bcsc/updateSecureWalletKey',
  UPDATE_SECURE_SECURITY_METHOD = 'bcsc/updateSecureSecurityMethod',
  UPDATE_SECURE_EVIDENCE_METADATA = 'bcsc/updateAdditionalEvidenceMetadata',
  ACCOUNT_SETUP_TYPE = 'bcsc/accountSetupType',
  DISMISSED_THIRD_PARTY_KEYBOARD_ALERT = 'bcsc/dismissedThirdPartyKeyboardAlert',
  SEEN_ONBOARDING_INTRO = 'bcsc/seenOnboardingIntro',
  SET_INSTALL_ID = 'bcsc/setInstallId',
  KEY_ROTATION_ATTEMPTED = 'bcsc/keyRotationAttempted',
  RATE_LIMIT_RECEIVED = 'bcsc/rateLimitReceived', // payload: [{ action, retryAt }]
  SET_VERIFICATION_SKIPPED = 'bcsc/setVerificationSkipped',
  SET_VERIFICATION_STARTED = 'bcsc/setVerificationStarted',
}

enum ModeDispatchAction {
  UPDATE_MODE = 'mode/updateMode',
}

enum MediatorDispatchAction {
  /** Drops a mediator from the developer-mode picker; Bifold only adds to or resets the list. */
  REMOVE_AVAILABLE_MEDIATOR = 'preferences/removeAvailableMediator',
}

export type BCDispatchAction =
  | DeveloperDispatchAction
  | DismissPersonCredentialOfferDispatchAction
  | RemoteDebuggingDispatchAction
  | BCSCDispatchAction
  | ModeDispatchAction
  | MediatorDispatchAction

export const BCDispatchAction = {
  ...DeveloperDispatchAction,
  ...DismissPersonCredentialOfferDispatchAction,
  ...RemoteDebuggingDispatchAction,
  ...BCSCDispatchAction,
  ...ModeDispatchAction,
  ...MediatorDispatchAction,
}

const remoteDebuggingState: RemoteDebuggingState = {
  enabledAt: undefined,
  sessionId: undefined,
}

const developerState: Developer = {
  enableProxy: false,
  /**
   * TODO (MD):
   * 1. Store the fact not the entire environment object ie: "PROD" | "SIT"
   * 2. Derive the environment object from the fact. (ie: bcsc-theme/state/environment).
   * 3. Migrate the the old persisted environment value to the new enum value
   */
  environment: getInitialEnvironment(),
  remoteDebugging: remoteDebuggingState,
  enableAppToAppPersonFlow: false,
}

const dismissPersonCredentialOfferState: DismissPersonCredentialOffer = {
  personCredentialOfferDismissed: false,
}

export const initialBCSCState: BCSCState = {
  appBuildHistory: [],
  hasAccount: false,
  selectedNickname: undefined,
  analyticsOptIn: false,
}

// The fields migrateBCSCState may add, kept in its return type even when T is inferred from a narrow
// literal that never mentions them (e.g. `{ reportUUID: 'x' }` in tests)
type MigratedBCSCFields = Pick<BCSCState, 'installId' | 'verificationSkipped' | 'verificationStarted'> &
  Partial<Pick<BCSCState, 'appBuildHistory' | 'registeredBuild'>>

interface BCSCDeprecatedFields {
  reportUUID?: string
  bannerMessages?: unknown[]
  appVersion?: string
  appBuildNumber?: string
  lastSeenAppVersion?: string
  lastSeenAppBuildNumber?: string
}

/**
 * Migrates a persisted BCSC state blob on load. Idempotent, read-side migrations:
 * - Legacy `reportUUID` (added bcsc-v4.0.2, #4060) → `installId`. Safe to remove once all installs
 *   have launched on v4.1 or later.
 * - Onboarded installs that predate `verificationSkipped`: a missing value is stamped "skipped" (`true`)
 *   so an upgrading install lands on Home rather than on the post-onboarding verify prompt. v3 upgrades
 *   have no persisted blob yet and are handled in useInitializeAccountStatus.
 * - Onboarded installs that predate `verificationStarted`: launches resumed whoever had stored
 *   `verificationSkipped: false` (Continue on the prompt, or Start on the Home card), so exactly those
 *   count as started.
 *  - `bannerMessages` is removed from the persisted blob (previously used to store a list of banners)
 *  - `registeredBuild` is seeded from the deprecated `appVersion`/`appBuildNumber` pair, and `appBuildHistory` from the
 *   deprecated `lastSeenApp*` pair (else the registered pair). The deprecated fields are dropped from the blob.
 */
export const migrateBCSCState = <T extends Partial<BCSCState> & BCSCDeprecatedFields>(
  persisted: T
): { bcsc: Omit<T, keyof BCSCDeprecatedFields> & MigratedBCSCFields; migrated: boolean } => {
  const {
    reportUUID,
    bannerMessages,
    appVersion,
    appBuildNumber,
    lastSeenAppVersion,
    lastSeenAppBuildNumber,
    ...rest
  } = persisted
  let bcsc: Omit<T, keyof BCSCDeprecatedFields> & MigratedBCSCFields = rest
  let migrated = false

  if (reportUUID !== undefined) {
    bcsc = { ...bcsc, installId: bcsc.installId ?? reportUUID }
    migrated = true
  }

  if (bcsc.hasAccount === true && bcsc.verificationSkipped === undefined) {
    bcsc = { ...bcsc, verificationSkipped: true }
    migrated = true
  }

  if (bcsc.hasAccount === true && bcsc.verificationStarted === undefined) {
    bcsc = { ...bcsc, verificationStarted: bcsc.verificationSkipped === false }
    migrated = true
  }

  if (bannerMessages !== undefined) {
    // The persisted blob had a `bannerMessages` array, which is no longer used
    migrated = true
  }

  // The registered pair is the build the server knows about, the last seen pair is the build last launched
  const oldRegisteredBuild = toAppBuild(appVersion, appBuildNumber)

  if (!bcsc.registeredBuild && oldRegisteredBuild) {
    bcsc = { ...bcsc, registeredBuild: oldRegisteredBuild }
    migrated = true
  }

  if (!bcsc.appBuildHistory?.length) {
    const seedBuild = toAppBuild(lastSeenAppVersion, lastSeenAppBuildNumber) ?? oldRegisteredBuild

    if (seedBuild) {
      bcsc = { ...bcsc, appBuildHistory: [seedBuild] }
      migrated = true
    }
  }

  return { bcsc, migrated }
}

export enum BCLocalStorageKeys {
  PersonCredentialOfferDismissed = 'PersonCredentialOfferDismissed',
  Environment = 'Environment',
  GenesisTransactions = 'GenesisTransactions',
  RemoteDebugging = 'RemoteDebugging',
  EnableProxy = 'EnableProxy',
  EnableAppToAppPersonFlow = 'EnableAppToAppPersonFlow',
  UserDeniedPushNotifications = 'userDeniedPushNotifications',
  DeviceToken = 'deviceToken',
  BCSC = 'BCSC',
  Mode = 'Mode',
  CachedJWK = 'CachedJWK',
  /** MEDIATOR_URL the mediator preferences were last reconciled with */
  MediatorUrl = 'MediatorUrl',
  /** Wrong PIN attempts in a row; read and written only by pin-lockout-service */
  PinAttempts = 'PinAttempts',
}

export const initialState: BCState = {
  ...defaultState,
  preferences: { ...defaultState.preferences, useDataRetention: false, disableDataRetentionOption: true },
  developer: developerState,
  dismissPersonCredentialOffer: dismissPersonCredentialOfferState,
  bcsc: initialBCSCState,
  bcscSecure: initialBCSCSecureState,
  // TODO (al): Remove this check once BC Wallet is decommissioned
  mode: Config.BUILD_TARGET === Mode.BCSC ? Mode.BCSC : Mode.BCWallet,
}

/** Applies `next` only while the saved details are still `expected`; otherwise the state is returned as it was. */
const replaceCredentialMetadataIfUnchanged = (
  state: BCState,
  expected: CredentialMetadata | undefined,
  next: CredentialMetadata | undefined
): BCState => {
  if (!isSameCredentialMetadata(state.bcsc.credentialMetadata, expected)) {
    return state
  }

  const bcsc = { ...state.bcsc, credentialMetadata: next }
  void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
  return { ...state, bcsc }
}

const applyVerificationStatusReceived = (
  state: BCState,
  received: Partial<Pick<VerificationStatusResponseData, 'status' | 'status_message'>>
): BCState => {
  const verificationRequestStatus = interpretVerificationStatus(received.status)
  // Never store an unrecognised status; the caller asks the token endpoint instead
  if (verificationRequestStatus === UNKNOWN_VERIFICATION_STATUS) {
    return state
  }
  // A pending answer fetched before a push landed must not replace the decision. A change of request
  // ID clears the status, so a decision still held here belongs to the current request.
  if (
    verificationRequestStatus === VerificationRequestStatus.PENDING &&
    isDecidedVerificationStatus(state.bcscSecure.verificationRequestStatus)
  ) {
    appLogger.info('Ignored a late pending verification status; a decision is already recorded', {
      recordedStatus: state.bcscSecure.verificationRequestStatus,
    })
    return state
  }
  // Only the cancelled banner shows the message
  const verificationRequestStatusMessage =
    verificationRequestStatus === VerificationRequestStatus.CANCELLED ? received.status_message : undefined
  if (
    verificationRequestStatus === state.bcscSecure.verificationRequestStatus &&
    verificationRequestStatusMessage === state.bcscSecure.verificationRequestStatusMessage
  ) {
    return state
  }
  const bcscSecure = { ...state.bcscSecure, verificationRequestStatus, verificationRequestStatusMessage }
  return { ...state, bcscSecure }
}

// A status belongs to one request, so it must not outlive a change of request ID
const applyVerificationRequestId = (state: BCState, verificationRequestId?: string): BCState => {
  if (verificationRequestId === state.bcscSecure.verificationRequestId) {
    return state
  }
  const bcscSecure = {
    ...state.bcscSecure,
    verificationRequestId,
    verificationRequestStatus: undefined,
    verificationRequestStatusMessage: undefined,
  }
  return { ...state, bcscSecure }
}

/**
 * Reads the entry an action carries and leaves the payload as it was. React reduces an action again
 * when it retries a render after an error, and a case that took its entry with `pop()` finds none then.
 *
 * @returns The last payload entry, or undefined when the action carries none.
 */
const readPayloadEntry = <T,>(action: ReducerAction<BCDispatchAction>): T | undefined => action.payload?.at(-1)

const bcReducer = (state: BCState, action: ReducerAction<BCDispatchAction>): BCState => {
  switch (action.type) {
    case MediatorDispatchAction.REMOVE_AVAILABLE_MEDIATOR: {
      const mediatorUrl: string | undefined = (action.payload ?? []).pop()
      const { availableMediators, selectedMediator } = state.preferences
      // The selected mediator is in use and stays listed
      if (!mediatorUrl || mediatorUrl === selectedMediator || !availableMediators.includes(mediatorUrl)) {
        return state
      }
      const preferences = {
        ...state.preferences,
        availableMediators: availableMediators.filter((url) => url !== mediatorUrl),
      }
      void PersistentStorage.storeValueForKey(LocalStorageKeys.Preferences, preferences)
      return { ...state, preferences }
    }
    case ModeDispatchAction.UPDATE_MODE: {
      const mode: Mode = (action?.payload || []).pop() || Mode.BCWallet
      if (state.mode === mode) {
        return state
      }
      const newState = { ...state, mode }
      void PersistentStorage.storeValueForKey<Mode>(BCLocalStorageKeys.Mode, mode)
      return newState
    }
    case RemoteDebuggingDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE: {
      const remoteDebugging = readPayloadEntry<RemoteDebuggingState>(action)
      if (!remoteDebugging) {
        return state
      }
      const { enabledAt, sessionId } = remoteDebugging
      const developer = { ...state.developer, remoteDebugging: { enabledAt, sessionId } }
      const newState = { ...state, developer }

      if (enabledAt) {
        void PersistentStorage.storeValueForKey<RemoteDebuggingState>(
          BCLocalStorageKeys.RemoteDebugging,
          developer.remoteDebugging
        )
      } else {
        void PersistentStorage.removeValueForKey(BCLocalStorageKeys.RemoteDebugging)
      }

      return newState
    }
    case DeveloperDispatchAction.UPDATE_ENVIRONMENT: {
      const environment = isProductionBundle() ? IASEnvironment.PROD : readPayloadEntry<IASEnvironment>(action)
      if (!environment) {
        return state
      }
      const developer = { ...state.developer, environment }

      void PersistentStorage.storeValueForKey<IASEnvironment>(BCLocalStorageKeys.Environment, developer.environment)

      return { ...state, developer }
    }
    case DeveloperDispatchAction.TOGGLE_PROXY: {
      const enableProxy: boolean = (action?.payload || []).pop() || false
      const developer = { ...state.developer, enableProxy }

      void PersistentStorage.storeValueForKey<boolean>(BCLocalStorageKeys.EnableProxy, developer.enableProxy)

      return { ...state, developer }
    }
    case DeveloperDispatchAction.TOGGLE_APP_TO_APP_PERSON_FLOW: {
      const enableAppToAppPersonFlow: boolean = (action?.payload || []).pop() || false
      const developer = { ...state.developer, enableAppToAppPersonFlow }

      void PersistentStorage.storeValueForKey<boolean>(
        BCLocalStorageKeys.EnableAppToAppPersonFlow,
        developer.enableAppToAppPersonFlow
      )

      return { ...state, developer }
    }
    case DismissPersonCredentialOfferDispatchAction.PERSON_CREDENTIAL_OFFER_DISMISSED: {
      const dismissal = readPayloadEntry<DismissPersonCredentialOffer>(action)
      if (!dismissal) {
        return state
      }
      const { personCredentialOfferDismissed } = dismissal
      const dismissPersonCredentialOffer = { ...state.dismissPersonCredentialOffer, personCredentialOfferDismissed }
      const newState = { ...state, dismissPersonCredentialOffer }

      // save to storage so notification doesn't reapper on app restart
      void PersistentStorage.storeValueForKey<DismissPersonCredentialOffer>(
        BCLocalStorageKeys.PersonCredentialOfferDismissed,
        newState.dismissPersonCredentialOffer
      )

      return newState
    }
    case BCDispatchAction.SET_HAS_ACCOUNT: {
      const hasAccount = (action?.payload || []).pop() ?? false
      const bcsc = { ...state.bcsc, hasAccount }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }
    case BCSCDispatchAction.SET_REGISTERED_BUILD: {
      const registeredBuild = state.bcsc.registeredBuild
      const currentBuild = { version: getVersion(), build: getBuildNumber() }
      if (isAppBuildEqual(registeredBuild, currentBuild)) {
        return state
      }

      const bcsc = { ...state.bcsc, registeredBuild: currentBuild }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }
    case BCSCDispatchAction.UPDATE_NICKNAME: {
      const nickname = (action?.payload || []).pop() ?? undefined
      const bcsc = { ...state.bcsc, selectedNickname: nickname }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }
    case BCSCDispatchAction.UPDATE_VIDEO_PROMPTS: {
      const prompts: VerificationPrompt[] = (action?.payload || []).pop() ?? []
      const bcsc = { ...state.bcsc, prompts }
      const newState = { ...state, bcsc }
      return newState
    }
    case BCSCDispatchAction.SAVE_PHOTO: {
      const photo = readPayloadEntry<Pick<BCSCState, 'photoPath' | 'photoMetadata'>>(action)
      if (!photo) {
        return state
      }
      const { photoPath, photoMetadata } = photo
      const bcsc = { ...state.bcsc, photoPath, photoMetadata }
      const newState = { ...state, bcsc }
      return newState
    }
    case BCSCDispatchAction.SAVE_VIDEO: {
      const video = readPayloadEntry<Pick<BCSCState, 'videoPath' | 'videoDuration'>>(action)
      if (!video) {
        return state
      }
      const { videoPath, videoDuration } = video
      const bcsc = { ...state.bcsc, videoPath, videoDuration }
      const newState = { ...state, bcsc }
      return newState
    }
    case BCSCDispatchAction.SAVE_VIDEO_THUMBNAIL: {
      const videoThumbnailPath = (action.payload ?? []).pop()
      const bcsc = { ...state.bcsc, videoThumbnailPath }
      const newState = { ...state, bcsc }
      return newState
    }
    case BCSCDispatchAction.RESET_SEND_VIDEO: {
      const bcsc = {
        ...state.bcsc,
        photoPath: undefined,
        photoMetadata: undefined,
        videoPath: undefined,
        videoDuration: undefined,
        videoThumbnailPath: undefined,
      }
      const newState = { ...state, bcsc }
      return newState
    }
    case BCSCDispatchAction.ADD_SAVED_SERVICE: {
      const serviceId = readPayloadEntry<string>(action)
      if (!serviceId) {
        return state
      }
      const savedServices = [...new Set([...state.bcscSecure.savedServices, serviceId])]
      const bcscSecure = { ...state.bcscSecure, savedServices }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.REMOVE_SAVED_SERVICE: {
      const serviceId = (action.payload ?? []).pop()
      const savedServices = state.bcscSecure.savedServices.filter((s) => s !== serviceId)
      const bcscSecure = { ...state.bcscSecure, savedServices }
      return { ...state, bcscSecure }
    }

    // batched state update to prevent re-renders
    case BCSCDispatchAction.SUCCESSFUL_AUTH: {
      const authentication = { ...state.authentication, didAuthenticate: true }
      const bcsc = { ...state.bcsc, hasAccount: true }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return { ...state, bcsc, authentication }
    }
    // Secure state management - not persisted to AsyncStorage
    case BCSCDispatchAction.HYDRATE_SECURE_STATE: {
      const partialSecureState: Partial<BCSCSecureState> = (action?.payload || []).pop() ?? {}
      const bcscSecure = { ...state.bcscSecure, ...partialSecureState, isHydrated: true }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.CLEAR_SECURE_STATE: {
      // Optionally accept a partial BCSCSecure state to merge with the initial state
      const partialSecureState: Partial<BCSCSecureState> = (action?.payload || []).pop() ?? {}
      const bcscSecure = { ...initialBCSCSecureState, ...partialSecureState }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_SERIAL: {
      const serial = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, serial }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_BIRTHDATE: {
      const birthdate = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, birthdate }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_DEVICE_CODE: {
      const deviceCode = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, deviceCode }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_USER_CODE: {
      const userCode = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, userCode }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT: {
      const deviceCodeExpiresAt = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, deviceCodeExpiresAt }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_CARD_PROCESS: {
      const cardProcess = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, cardProcess }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_USER_METADATA: {
      const userMetadata = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, userMetadata }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT: {
      const draft: ResidentialAddressDraft | undefined = (action?.payload || []).pop() ?? undefined
      // A draft is a pending edit of userMetadata.address, so it is only kept while that record is in
      // memory. The address screen writes its draft as it unmounts, and a lock or a verification reset
      // unmounts it by clearing the secure state first: that write lands here after the clear and must
      // not bring the input back.
      const residentialAddressDraft = state.bcscSecure.userMetadata ? draft : undefined
      const bcscSecure = { ...state.bcscSecure, residentialAddressDraft }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_REFRESH_TOKEN: {
      const refreshToken = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, refreshToken }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN: {
      const registrationAccessToken = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, registrationAccessToken }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_ACCESS_TOKEN: {
      const accessToken = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, accessToken }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_IS_EMAIL_VERIFIED: {
      const isEmailVerified = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, isEmailVerified }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_USER_SKIPPED_EMAIL_VERIFICATION: {
      const userSkippedEmailVerification = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, userSkippedEmailVerification }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS: {
      const emailAddress = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, emailAddress }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_USER_SUBMITTED_VERIFICATION_VIDEO: {
      const userSubmittedVerificationVideo = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, userSubmittedVerificationVideo }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_VIDEO_SUBMITTED_AT: {
      const verificationVideoSubmittedAt = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, verificationVideoSubmittedAt }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_ID: {
      return applyVerificationRequestId(state, (action?.payload || []).pop() ?? undefined)
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_SHA: {
      const verificationRequestSha = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, verificationRequestSha }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS: {
      const verificationRequestStatus = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, verificationRequestStatus }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_STATUS_MESSAGE: {
      const verificationRequestStatusMessage = (action?.payload || []).pop() ?? undefined
      const bcscSecure = { ...state.bcscSecure, verificationRequestStatusMessage }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.VERIFICATION_STATUS_RECEIVED: {
      return applyVerificationStatusReceived(state, (action?.payload || []).pop() ?? {})
    }
    case BCSCDispatchAction.UPDATE_SECURE_VERIFICATION_OPTIONS: {
      const verificationOptions = (action?.payload || []).pop() ?? []
      const bcscSecure = { ...state.bcscSecure, verificationOptions }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.CREDENTIAL_RECORD_SAVED: {
      // The record just written is new and active, and writing it ends the verify flow
      const bcscSecure = {
        ...state.bcscSecure,
        hasCredentialRecord: true,
        credentialDeactivated: false,
        inVerifyFlow: false,
      }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_IN_VERIFY_FLOW: {
      const inVerifyFlow = (action?.payload || []).pop() ?? false
      const bcscSecure = { ...state.bcscSecure, inVerifyFlow }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_WALLET_KEY: {
      // An entry of undefined clears the key, so only an action that carries no entry is ignored
      if (!action.payload?.length) {
        return state
      }
      const [walletKey] = action.payload as [string | undefined]
      const bcscSecure = { ...state.bcscSecure, walletKey }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_SECURITY_METHOD: {
      const securityMethod = readPayloadEntry<SecurityMethod>(action)
      if (!securityMethod) {
        return state
      }
      const bcscSecure = { ...state.bcscSecure, securityMethod }
      return { ...state, bcscSecure }
    }
    case BCSCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA: {
      const additionalEvidenceData = readPayloadEntry<EvidenceMetadata[]>(action)
      if (!additionalEvidenceData) {
        return state
      }
      const bcscSecure = { ...state.bcscSecure, additionalEvidenceData }
      return { ...state, bcscSecure }
    }

    case BCSCDispatchAction.CLEAR_BCSC: {
      // Optionally accept a partial BCSC state to merge with the initial state
      const partialBcscState: Partial<BCSCState> = (action?.payload || []).pop() ?? {}
      // installId is applied last so state's existing id always wins over the payload (including an
      // explicit undefined); a caller-supplied id is only used as a fallback when state has none.
      const bcsc = {
        ...initialBCSCState,
        ...partialBcscState,
        installId: state.bcsc.installId ?? partialBcscState.installId,
        // Like installId, the build history belongs to the install, not the account; registeredBuild does not
        appBuildHistory: state.bcsc.appBuildHistory,
      }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.DISMISS_BANNER: {
      const bannerId = readPayloadEntry<{ bannerId?: BCSCBanner }>(action)?.bannerId
      if (!bannerId) {
        return state
      }
      const dismissedBanners = {
        ...state.bcsc.dismissedBanners,
        [bannerId]: { dismissedAt: Date.now() },
      }

      const bcsc = { ...state.bcsc, dismissedBanners }
      const newState = { ...state, bcsc }

      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.UPDATE_ANALYTICS_OPT_IN: {
      const analyticsOptIn = readPayloadEntry<boolean>(action) ?? false
      const bcsc = { ...state.bcsc, analyticsOptIn }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.ACCOUNT_SETUP_TYPE: {
      const accountType = (action?.payload || []).pop() ?? undefined
      const bcsc = { ...state.bcsc, accountSetupType: accountType }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.DISMISSED_THIRD_PARTY_KEYBOARD_ALERT: {
      // this should use the date as a key, so this variable is always up to date...
      const hasDismissed = (action?.payload || []).pop() ?? undefined
      const bcsc = { ...state.bcsc, hasDismissedThirdPartyKeyboardAlert: hasDismissed }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }
    case BCSCDispatchAction.SEEN_ONBOARDING_INTRO: {
      const hasSeen = readPayloadEntry<boolean>(action) ?? true
      const bcsc = { ...state.bcsc, hasSeenOnboardingIntro: hasSeen }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }
    case BCDispatchAction.UPDATE_CREDENTIAL_METADATA: {
      const credentialMetadata = (action?.payload || []).pop() ?? undefined
      const bcsc = { ...state.bcsc, credentialMetadata }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.REPLACE_CREDENTIAL_METADATA_IF_UNCHANGED: {
      const [expected, next] = action?.payload ?? []
      return replaceCredentialMetadataIfUnchanged(state, expected, next)
    }

    case BCSCDispatchAction.UPDATE_ACCEPTED_TERMS_OF_USE_VERSION: {
      const acceptedTermsOfUseVersion = readPayloadEntry<string>(action)
      const bcsc = { ...state.bcsc, acceptedTermsOfUseVersion }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.SET_INSTALL_ID: {
      const installId = (action?.payload || []).pop()
      const bcsc = { ...state.bcsc, installId }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.KEY_ROTATION_ATTEMPTED: {
      const lastKeyRotationAttemptAt = readPayloadEntry<string>(action)
      const bcsc = { ...state.bcsc, lastKeyRotationAttemptAt }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.RATE_LIMIT_RECEIVED: {
      const limit = readPayloadEntry<{ action?: RateLimitedAction; retryAt?: string }>(action)
      if (!limit?.action) {
        return state
      }
      const bcsc = {
        ...state.bcsc,
        rateLimitRetryAt: { ...state.bcsc.rateLimitRetryAt, [limit.action]: limit.retryAt },
      }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.SET_VERIFICATION_SKIPPED: {
      const verificationSkipped: boolean | undefined = (action?.payload || []).pop()
      const bcsc = { ...state.bcsc, verificationSkipped }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    case BCSCDispatchAction.SET_VERIFICATION_STARTED: {
      const verificationStarted: boolean | undefined = (action?.payload || []).pop()
      const bcsc = { ...state.bcsc, verificationStarted }
      const newState = { ...state, bcsc }
      void PersistentStorage.storeValueForKey<BCSCState>(BCLocalStorageKeys.BCSC, bcsc)
      return newState
    }

    default:
      // log any BDDispatch actions that are not handled by the reducer
      if (Object.values(BCDispatchAction).includes(action.type)) {
        appLogger.error('Unhandled reducer action', { actionType: action.type })
      }
      return state
  }
}

// @ts-expect-error - states for the bifoldReducer and bcReducer are different, still works though
export const reducer = mergeReducers(bifoldReducer, bcReducer)
