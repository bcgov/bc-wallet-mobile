import { ViewStyle } from 'react-native'
import {
  DigitalServicesCardCredentialIdentityDEV,
  DigitalServicesCardCredentialIdentityPROD,
  DigitalServicesCardCredentialIdentityQA,
  DigitalServicesCardCredentialIdentitySIT,
} from './utils/credential-repository'

// TODO (MD): Normalize casing of constants (ie: SCREAMING_SNAKE_CASE vs camelCase) and group them in a more structured way (ie: AnalyticsConstants, BCSCConstants, etc.)

// TODO (al): Remove the app modes, and the store's `mode` with them, once BC Wallet is decommissioned
export enum Mode {
  BCWallet = 'bcwallet',
  BCSC = 'bcsc',
}

export const autoDisableRemoteLoggingIntervalInMinutes = 60
export const surveyMonkeyUrl = 'https://www.surveymonkey.com/r/7BMHJL8'
export const surveyMonkeyExitUrl = 'https://www.surveymonkey.com/survey-thanks'
export const hitSlop = { top: 44, bottom: 44, left: 44, right: 44 }
export interface CredentialRestrictionEnvironment {
  credDefIDs: readonly string[]
  invitationUrl: string
}

export const AttestationRestrictions: { [key: string]: CredentialRestrictionEnvironment } = {
  Development: {
    credDefIDs: ['NXp6XcGeCR2MviWuY51Dva:3:CL:33557:bcwallet', 'NXp6XcGeCR2MviWuY51Dva:3:CL:33557:bcwallet_dev_v2'],
    invitationUrl:
      'https://traction-acapy-dev.apps.silver.devops.gov.bc.ca?c_i=eyJAdHlwZSI6ICJodHRwczovL2RpZGNvbW0ub3JnL2Nvbm5lY3Rpb25zLzEuMC9pbnZpdGF0aW9uIiwgIkBpZCI6ICI0OGRkNzViNi0wMGI4LTQwZGItOTYxNy01MWIwNDZhZDI0MmEiLCAibGFiZWwiOiAiQkNBdHRlc3RhdGlvblNlcnZpY2VfREVWIiwgInJlY2lwaWVudEtleXMiOiBbIkVjZ0Q5VzRTVGVxa21zU1pOWUpBUEdRV2Y0d25IRFR5U01UUFJDdHpYRUVaIl0sICJzZXJ2aWNlRW5kcG9pbnQiOiAiaHR0cHM6Ly90cmFjdGlvbi1hY2FweS1kZXYuYXBwcy5zaWx2ZXIuZGV2b3BzLmdvdi5iYy5jYSIsICJpbWFnZVVybCI6ICJodHRwOi8vZXhhbXBsZS5jb20vIn0=',
  },
  Test: {
    credDefIDs: ['RycQpZ9b4NaXuT5ZGjXkUE:3:CL:120:bcwallet', 'RycQpZ9b4NaXuT5ZGjXkUE:3:CL:120:bcwallet_test_v2'],
    invitationUrl:
      'https://traction-acapy-test.apps.silver.devops.gov.bc.ca?c_i=eyJAdHlwZSI6ICJodHRwczovL2RpZGNvbW0ub3JnL2Nvbm5lY3Rpb25zLzEuMC9pbnZpdGF0aW9uIiwgIkBpZCI6ICJkYzc1YTExMy1iZGM5LTRmNGEtYjM1YS04NTIyNzQ1ZjdkOTEiLCAibGFiZWwiOiAiQkNBdHRlc3RhdGlvblNlcnZpY2UiLCAicmVjaXBpZW50S2V5cyI6IFsiOVRmYm45c2drYlZvdGNQaWpSYm1oeEVuZnVteWNvVVl0ZHJ5dWpiN242cHEiXSwgInNlcnZpY2VFbmRwb2ludCI6ICJodHRwczovL3RyYWN0aW9uLWFjYXB5LXRlc3QuYXBwcy5zaWx2ZXIuZGV2b3BzLmdvdi5iYy5jYSJ9',
  },
  Production: {
    credDefIDs: ['XqaRXJt4sXE6TRpfGpVbGw:3:CL:655:bcwallet'],
    invitationUrl:
      'https://traction-acapy-prod.apps.silver.devops.gov.bc.ca?c_i=eyJAdHlwZSI6ICJodHRwczovL2RpZGNvbW0ub3JnL2Nvbm5lY3Rpb25zLzEuMC9pbnZpdGF0aW9uIiwgIkBpZCI6ICI0NjhkODE1ZC04OWY3LTQ4MGYtOGE1Yy1kNDllMjYyMjg4YTkiLCAibGFiZWwiOiAiQkNBdHRlc3RhdGlvblNlcnZpY2UiLCAicmVjaXBpZW50S2V5cyI6IFsiQ2pKbTkzVnRrcURSRTNROTVUeXpGN2lhNVRCdlJrVTU4MWNHZXZYU0FHaWoiXSwgInNlcnZpY2VFbmRwb2ludCI6ICJodHRwczovL3RyYWN0aW9uLWFjYXB5LXByb2QuYXBwcy5zaWx2ZXIuZGV2b3BzLmdvdi5iYy5jYSJ9',
  },
} as const

export const PlayIntegrityCloudProjects = {
  attestationController: '270607296846',
  ias: '1050427621187',
} as const

export const appleAppStoreUrl = 'https://apps.apple.com/ca/app/bc-wallet/id1587380443'
export const googlePlayStoreUrl = 'https://play.google.com/store/apps/details?id=ca.bc.gov.BCWallet&hl=en-CA'
export const appHelpUrl = 'https://www2.gov.bc.ca/gov/content/governments/government-id/bc-wallet/help'

export const BCThemeNames = {
  BCWallet: 'bcwallet',
  Dark: 'dark',
  Light: 'light',
} as const

// BCSC Constants
export const BCSC_PROD_BUNDLE_ID = 'ca.bc.gov.id.servicescard'
export const BCSC_EMAIL_NOT_PROVIDED = 'Not provided'
export const BCSC_APPLE_STORE_URL = 'https://apps.apple.com/us/app/id1234298467'
export const BCSC_GOOGLE_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=ca.bc.gov.id.servicescard'
export const ACCOUNT_SERVICES_URL = 'https://id.gov.bc.ca/account/services'
export const TERMS_OF_USE_URL = 'https://id.gov.bc.ca/static/termsOfUse.html'
export const FEEDBACK_URL = 'https://id.gov.bc.ca/static/feedback.html'
export const ACCESSIBILITY_URL =
  'https://www2.gov.bc.ca/gov/content/governments/government-id/bcservicescardapp#accessibility'
// appending param fromapp=1 to certain id.gov urls automatically removes header and footer and such
export const BC_LOGIN_PRIVACY_URL = 'https://id.gov.bc.ca/static/privacy.html?fromapp=1'
export const SECURE_APP_LEARN_MORE_URL = 'https://id.gov.bc.ca/static/help/secure_app.html?fromapp=1'
export const CONTACT_US_HELP_URL = 'https://id.gov.bc.ca/static/help/contact-us.html'
export const GET_BCSC_CARD_URL =
  'https://www2.gov.bc.ca/gov/content/governments/government-id/bc-services-card/your-card/get-a-card'
export const ANALYTICS_URL =
  'https://www2.gov.bc.ca/gov/content/governments/services-for-government/service-experience-digital-delivery/web-content-development-guides/analytics'
export const BC_SERVICE_LOCATION_URL = 'https://www2.gov.bc.ca/gov/content?id=FD6DB5BA2A5248038EEF54D9F9F37C4D'
export const REPORT_SUSPICIOUS_URL =
  'https://www2.gov.bc.ca/gov/content/governments/government-id/bcservicescardapp/help'
export const WALLET_LEARN_MORE_URL = 'https://id.gov.bc.ca/static/help/topics.html'

//TODO: replace hardcoded values with enums
export enum VerificationRequestStatus {
  PENDING = 'pending',
  CANCELLED = 'cancelled',
  VERIFIED = 'verified',
}

export enum HelpCentreUrl {
  HOME = 'https://id.gov.bc.ca/static/help/topics.html?fromapp=1',
  CONTACT_US = 'https://id.gov.bc.ca/static/help/contact-us.html?fromapp=1',
  HOW_TO_SETUP = 'https://id.gov.bc.ca/static/help/setup_app.html?fromapp=1',
  ACCEPTED_IDENTITY_DOCUMENTS = 'https://id.gov.bc.ca/static/help/accepted-id.html?fromapp=1',
  VERIFICATION_METHODS = 'https://id.gov.bc.ca/static/help/verify_why.html?fromapp=1#section-options-app',
  VERIFY_IN_PERSON = 'https://id.gov.bc.ca/static/help/verify_why.html?fromapp=1#section-inperson',
  VERIFY_CALL = 'https://id.gov.bc.ca/static/help/verify_why.html?fromapp=1#section-call',
  QUICK_SETUP_OF_ADDITIONAL_DEVICES = 'https://id.gov.bc.ca/static/help/setup_qrcode.html?fromapp=1',
  HELP_CHECK_BCSC = 'https://id.gov.bc.ca/static/help/cardhelp.html?fromapp=1',
  AUDIO_VIDEO_TROUBLESHOOTING = 'https://id.gov.bc.ca/static/help/audio_video_tips.html?fromapp=1',
  FORGOT_PIN = 'https://id.gov.bc.ca/static/help/secure_app.html?fromapp=1#section-forgotpin',
  INFO_SHARED = 'https://id.gov.bc.ca/static/help/info_shared.html?fromapp=1',
  COMPUTER_LOGIN = 'https://id.gov.bc.ca/static/help/login_fromcomputer.html?fromapp=1',
  VERIFY_EMAIL = 'https://id.gov.bc.ca/static/help/email.html?fromapp=1',
}

export const formStringLengths = {
  minimumLength: 1,
  maximumLength: 30,
} as const
export const PIN_LENGTH = 6
// How long a read or write of the PIN attempt record may take before a PIN check or unlock gives up on it
export const PIN_ATTEMPTS_STORAGE_TIMEOUT_MS = 5000
export const DEFAULT_AUTO_LOCK_TIME_MIN = 5
export const PAIRING_CODE_LENGTH = 6
export const RECONNECTION_GRACE_PERIOD_MS = 3000
export const KEEP_ALIVE_INTERVAL_MS = 30000
export const CROP_DELAY_MS = 11000
export const ONBOARDING_ICON_IMAGE_SIZE = 125

// Date time constants
export const ACCOUNT_EXPIRATION_DATE_FORMAT = 'MMMM D, YYYY'
export const ACCOUNT_EXPIRATION_WARNING_DAYS = 30
export const FIVE_MINUTES_IN_SECONDS = 5 * 60
/**
 * Ceiling on how long the main stack holds its startup loading screen waiting for system checks to
 * complete. An unreachable or hung endpoint must not be able to strand the app behind the loading
 * screen indefinitely.
 */
export const SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS = 4 * 1000
/**
 * How long the main stack's own loading view stays a plain backdrop before it shows the waiting screen.
 * Shorter than the root slide that brings the stack in, so a wait that ends within the slide (the usual
 * case) shows no spinner at all, while a longer one is explained before the slide ends.
 */
export const STACK_LOADING_REVEAL_DELAY_MS = 250
/**
 * Time to live for the in-memory IAS JWK cache (1 hour). Once expired, the next fetch goes back to the
 * network so a server key rotation is picked up without an app restart.
 */
export const JWK_CACHE_TTL_MS = 60 * 60 * 1000

/**
 * Default timeout for API requests (90s). IAS server has a global 60s timeout.
 * Padding the client side timeout (1.5x) so we can determine if a request is failing server side or client side, based on the timeout difference
 */
export const BCSC_API_TIMEOUT_MS = 90 * 1000

/**
 * Ceiling on how long startup waits for the first server status to learn whether an update is required.
 * Counted once from launch, so a refetch on returning to the app does not extend it. It caps this wait only:
 * startup still needs the API client, whose config request can take longer. Matches the main stack's ceiling;
 * a required update learned of later still cuts in.
 */
export const UPDATE_CHECK_STARTUP_MAX_WAIT_MS = SYSTEM_CHECK_LOADING_GATE_MAX_WAIT_MS

/**
 * Timeout for evidence binary uploads: 10 minutes, gives plenty of time for large uploads
 * over slow networks to finish work without hanging on a pending screen forever
 */
export const EVIDENCE_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000 // 10 minutes

// Notification constants
/**
 * Notifications within this window of expiring (or already expired) show the yellow
 * "attention" state to warn the user before the item becomes unusable / is removed.
 */
export const NOTIFICATION_EXPIRY_WARNING_WINDOW_MS = 60 * 60 * 1000 // 1 hour
/** How often the notifications list re-evaluates time-based rules (TTL removal, expiry warnings). */
export const NOTIFICATION_REFRESH_INTERVAL_MS = 60_000
export const enum DaysOfTheWeek {
  MONDAY = 'MONDAY',
  TUESDAY = 'TUESDAY',
  WEDNESDAY = 'WEDNESDAY',
  THURSDAY = 'THURSDAY',
  FRIDAY = 'FRIDAY',
  SATURDAY = 'SATURDAY',
  SUNDAY = 'SUNDAY',
}
export const ICON_CIRCLE_SIZE = 36
export const ICON_INNER_SIZE = 20
export const CLOSE_ICON_SIZE = 24
export const ICON_CIRCLE_INNER_ICON_SIZE = 18
export const ICON_SIZE = 24

// BCSC Video constants
export const VIDEO_RESOLUTION_480P = { width: 640, height: 480 } // standard definition video resolution
export const PHOTO_RESOLUTION_720P = { width: 1280, height: 720 } // high definition photo resolution
export const PHOTO_RESOLUTION_1080P = { width: 1920, height: 1080 } // full high definition photo resolution
export const SELFIE_VIDEO_FRAME_RATE = 24
export const MAX_SELFIE_VIDEO_DURATION_SECONDS = 30
export const DEFAULT_SELFIE_VIDEO_FILENAME = 'selfieVideo.mp4'
export const VIDEO_MP4_MIME_TYPE = 'video/mp4'
export const MIN_PROMPT_DURATION_SECONDS = 2
export const MIN_SELFIE_VIDEO_DURATION_SECONDS = 6
export const SELFIE_VIDEO_EXPIRY_MS = 4.5 * 60 * 1000
export const SELFIE_VIDEO_EXPIRY_CHECK_INTERVAL_MS = 1000
export const enum LIVE_CALL_UNAVAILABLE_REASONS {
  MAINTENANCE = 'MAINTENANCE',
  HOLIDAY = 'HOLIDAY',
}

// File chunking constants
export const DEFAULT_CHUNK_SIZE = 1024 * 1024 // 1 MB

// Styling constants
export const DEFAULT_HEADER_TITLE_CONTAINER_STYLE: ViewStyle = { flexShrink: 1, maxWidth: '68%' }

// Barcode scanner constants
export const BC_SERVICES_CARD_BARCODE = 'code-39'
export const OLD_BC_SERVICES_CARD_BARCODE = 'code-128'
export const DRIVERS_LICENSE_BARCODE = 'pdf-417'

// Endpoint path constants
export const VERIFY_DEVICE_ASSERTION_PATH = 'v3/mobile/assertion'

// Error constants
export const UNKNOWN_APP_ERROR_STATUS_CODE = 9999
export const FATAL_UNRECOVERABLE_ERROR_STATUS_CODE = 9998
export const USER_REPORT_ERROR_CODE = 0

// Validation constants
export const MINIMUM_VERIFICATION_AGE = 12
export const MAXIMUM_VERIFICATION_AGE = 120

// Analytics constants
export const ANALYTICS_APP_ID_PREFIX = 'Snowplow_standalone_IDIMapp_'

// Device Count Banner cooldown period
export const DEVICE_COUNT_BANNER_COOLDOWN_MS_DEV = 30 * 60 * 1000 // DEV: Banner will not be shown for 30 minutes after user 'deletes' the banner
export const DEVICE_COUNT_BANNER_COOLDOWN_MS_PROD = 30 * 24 * 60 * 60 * 1000 // PROD: Banner will not be shown for 30 days after user 'deletes' the banner

// Agent constants
export const WALLET_ID = 'bc-wallet-bcsc'
export const CACHED_LEDGERS_TTL_DAYS = 1
export const CACHED_LEDGER_READ_TIMEOUT_MS = 3000

// Shadow constants
export const SHADOW_CASTER_HEIGHT = 1
export const SHADOW_SIZE = 3
export const SHADOW_COLOR = '#000'
export const SHADOW_OPACITY = 0.9
export const SHADOW_RADIUS = SHADOW_SIZE
export const SHADOW_OFFSET_DOWN = { width: 0, height: SHADOW_SIZE }
export const SHADOW_OFFSET_UP = { width: 0, height: -SHADOW_SIZE }

// Native header shadow: cast by the opaque header container itself (not a drop-shadow caster strip), so
// it renders cleanly below the header. Kept subtle so it reads as a light divider. Shared by the BCSC
// tab header and the (Bifold-rendered) wallet header so the two stay matched. `elevation` drives the
// Android equivalent, since the theme's default header elevation is 0.
export const HEADER_SHADOW: ViewStyle = {
  shadowColor: SHADOW_COLOR,
  shadowOffset: SHADOW_OFFSET_DOWN,
  shadowOpacity: 0.2,
  shadowRadius: SHADOW_RADIUS,
  elevation: 4,
  borderBottomWidth: 0,
}

// What a tab navigator that uses `createTabHeader` passes as `sceneContainerStyle`, so Android draws
// HEADER_SHADOW. The scene container is a plain View with only a background colour, so React Native
// flattens it: the header is mounted next to it, directly under react-native-screens' `Screen`. Unlike a
// React Native view, that `Screen` clips each child's drawing to the child's own bounds, and the
// elevation shadow, drawn below the header, is cut off. `isolation` makes the scene container a stacking
// context, which keeps it as the header's parent. It changes nothing else, on either platform.
export const TAB_SCENE_CONTAINER_STYLE: ViewStyle = { isolation: 'isolate' }

// Credential constants
// TODO (MD): Pull these values from well-known urls or remote config (ie: Firebase Remote Config)
export const DIGITAL_SERVICES_CARD_CREDENTIAL_IDENTITY_RECORDS = [
  DigitalServicesCardCredentialIdentityPROD,
  DigitalServicesCardCredentialIdentitySIT,
  DigitalServicesCardCredentialIdentityQA,
  DigitalServicesCardCredentialIdentityDEV,
]
export const DIGITAL_SERVICES_CARD_CREDENTIAL_DEFINITION_IDS = DIGITAL_SERVICES_CARD_CREDENTIAL_IDENTITY_RECORDS.map(
  (identity) => identity.credDefId
)
export const DIGITAL_SERVICES_CARD_SCHEMA_IDS = DIGITAL_SERVICES_CARD_CREDENTIAL_IDENTITY_RECORDS.map(
  (identity) => identity.schemaId
)
