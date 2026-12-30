import { TestIds } from '../test-ids/registry.js'
import { bcsc, defineScreen } from './core/index.js'

/**
 * Auth (returning-user unlock) stack screen objects.
 *
 * Cold-start model: `didAuthenticate` is in-memory, so every launch of an onboarded user goes
 * AccountLanding → EnterPIN → Home. AuthIntro (the returning-user copy of the onboarding intro,
 * shown only when `hasSeenOnboardingIntro` was never recorded) reuses `OnboardingIntroScreen`
 * from `./onboarding.js` — it is the same component.
 */

const auth = TestIds.auth

/** Returning-user landing. `primary` (Unlock) → EnterPIN · `menu` (header-left) → AuthSettings. */
export const AccountLandingScreen = defineScreen({
  self: bcsc(auth.accountLanding.unlock),
  primary: bcsc(auth.accountLanding.unlock),
  menu: bcsc(auth.accountLanding.settings),
})

/**
 * Pre-authentication settings (`AuthSettings`, the AccountLanding header-left destination). Same
 * `SettingsContent` as Main/Onboarding, but `didAuthenticate` is still false so the whole
 * `AuthenticatedSection` is ABSENT; the always-rendered `ContactUs` row is the arrival marker.
 */
export const AuthSettingsScreen = defineScreen({
  self: bcsc(TestIds.main.settings.contactUs),
  back: bcsc(TestIds.common.back),
  links: {
    // Absent until the footer version line is tapped into developer mode (see `helpers/developer.ts`).
    developerMode: bcsc(TestIds.main.settings.developerMode),
  },
})

/**
 * Existing-PIN entry (`EnterPIN`). Filling all 6 digits auto-submits; `primary` (Continue) is the
 * manual fallback when auto-submit doesn't fire.
 */
export const EnterPINScreen = defineScreen({
  self: bcsc(auth.enterPin.pin),
  primary: bcsc(auth.enterPin.continue),
  back: bcsc(TestIds.common.back),
  inputs: {
    pin: bcsc(auth.enterPin.pin),
  },
  links: {
    getHelp: bcsc(auth.enterPin.getHelp),
    pinVisibility: bcsc(auth.enterPin.pinVisibility),
  },
})

/**
 * "Confirm it's your device" (`DeviceAuthInfo`) — the interstitial before EVERY device-auth unlock
 * until `hideConfirmation` is ticked. `primary` (Continue) raises the OS prompt. Keyed on the checkbox
 * because `Continue` is shared by a dozen screens.
 */
export const ConfirmDeviceAuthScreen = defineScreen({
  self: bcsc(auth.confirmDeviceAuthInfo.hideConfirmation),
  primary: bcsc(auth.confirmDeviceAuthInfo.continue),
  links: {
    hideConfirmation: bcsc(auth.confirmDeviceAuthInfo.hideConfirmation),
  },
})

/**
 * "App reset for security" (`DeviceAuthAppReset`) — where a device-auth account lands when the OS
 * lock was removed after enrolment. Assert only: `primary` (SetUpApp) factory-resets the app.
 */
export const DeviceAuthAppResetScreen = defineScreen({
  self: bcsc(auth.deviceAuthAppReset.setUpApp),
  primary: bcsc(auth.deviceAuthAppReset.setUpApp),
  links: {
    learnMore: bcsc(auth.deviceAuthAppReset.learnMore),
  },
})

/**
 * Timed lockout screen (route "Too many PIN attempts") — shown after five consecutive wrong PINs.
 * The app's attempt count persists across relaunches and escalates (5 → 1 min, 10 → 10 min, …);
 * `AccountLanding`'s Unlock goes straight here while locked. `RemoveAccount` is the screen's only
 * testID; the wrong-PIN inline error on EnterPIN has none (match its "Incorrect PIN" copy by text).
 * `primary` removes nothing itself: it opens the shared remove-account confirmation
 * (`RemoveAccountConfirmScreen` in `main.ts`), and Back returns here.
 */
export const LockoutScreen = defineScreen({
  self: bcsc(auth.lockout.removeAccount),
  primary: bcsc(auth.lockout.removeAccount),
})

/**
 * The in-app WebView over the PIN stack (`AuthWebView` — EnterPIN's Get Help, the help menu's Learn More).
 * It renders no content testIDs: prove arrival with `helpers/webview.ts` expectWebViewOpen, then pop it with
 * the header `back` (mirrors `OnboardingWebViewScreen`).
 */
export const AuthWebViewScreen = defineScreen({
  self: bcsc(TestIds.common.back),
  back: bcsc(TestIds.common.back),
})
