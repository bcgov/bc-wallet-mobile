import assert from 'node:assert/strict'
import {
  BACKGROUND_LOCK_SECONDS,
  BACKGROUND_NO_LOCK_SECONDS,
  TEST_PIN,
  Timeouts,
  WRONG_TEST_PIN,
} from '../../../src/constants.js'
import {
  backgroundAppFor,
  relaunchApp,
  selectAccountLandingIfPresent,
  unlockWithPin,
} from '../../../src/flows/auth.js'
import { skipToHome } from '../../../src/flows/onboarding.js'
import { probeAnyScreen } from '../../../src/helpers/screens.js'
import { expectWebViewOpen } from '../../../src/helpers/webview.js'
import { AccountLandingScreen, AuthWebViewScreen, EnterPINScreen, LockoutScreen } from '../../../src/screens/auth.js'
import { AutoLockScreen, HomeScreen, RemoveAccountConfirmScreen, SettingsScreen } from '../../../src/screens/main.js'

/** How EnterPIN's inline rejections start (`BCSC.EnterPIN.*`, en), the last-attempt warning included. No testID. */
const PIN_REJECTION = 'Incorrect PIN'

async function isPinRejected(): Promise<boolean> {
  const selector = driver.isIOS
    ? `-ios predicate string:label BEGINSWITH "${PIN_REJECTION}"`
    : `android=new UiSelector().textStartsWith("${PIN_REJECTION}")`
  return $(selector)
    .isDisplayed()
    .catch(() => false)
}

/**
 * Auth/unlock journey.
 *
 * Arrange is UI-driven: onboard + skip to unverified Home, then every relaunch lands on
 * AccountLanding → EnterPIN (`didAuthenticate` is in-memory). Ordered checkpoints, slowest and most
 * state-changing last: unlock happy path → wrong-PIN inline error (single miss; the attempt
 * count resets on the subsequent success) → five consecutive misses → the timed Lockout screen →
 * its Remove account confirmation, cancelled → the lock's unattended expiry → the background-timeout
 * lock (TERMINAL: it leaves auto-lock at 1 minute, which would race every checkpoint after it).
 *
 * The two unattended waits (~1-minute lockout countdown, 70s background) make this the longest of
 * the cheap journeys. Both are the assertion, not overhead.
 *
 * SessionRecovery is deliberately absent: `sessionRecoveryRequired` is derived at hydration from a
 * verified account with no refresh token, so it is unreachable from this unverified session.
 */

describe('Auth journey: unlock', () => {
  it('onboards and skips to unverified Home', async () => {
    await skipToHome()
  })

  it('relaunches to AccountLanding and unlocks with the PIN', async () => {
    await unlockWithPin(TEST_PIN, { relaunch: true })
  })

  it('opens Get Help (Forgot PIN) from the PIN screen', async () => {
    await relaunchApp()
    await selectAccountLandingIfPresent()
    await AccountLandingScreen.tap('primary')
    await EnterPINScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
    // GetHelp pushes the Forgot-PIN AuthWebView. Its content has no testIDs, so assert the native WebView
    // element. The stack detaches the PIN screen while the webview covers it, so seeing the PIN field
    // again proves that Back closed the webview.
    await EnterPINScreen.link('getHelp')
    await expectWebViewOpen({ timeout: Timeouts.SCREEN_TRANSITION })
    await AuthWebViewScreen.back.tap()
    await EnterPINScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('rejects a wrong PIN inline and unlocks on retry', async () => {
    await relaunchApp()
    await selectAccountLandingIfPresent()
    await AccountLandingScreen.tap('primary')
    await EnterPINScreen.expectVisible(Timeouts.SCREEN_TRANSITION)

    // The rejection copy is build-dependent (current main renders "Incorrect PIN"; older builds
    // clear the field behind a red "Enter your PIN" prompt) and has no testID — so assert the
    // behavior, not the copy: a wrong PIN must NOT unlock, and the correct PIN must then recover.
    await EnterPINScreen.fill('pin', WRONG_TEST_PIN)
    if (await HomeScreen.isPresent(Timeouts.ELEMENT_VISIBLE)) {
      throw new Error('Wrong PIN unexpectedly unlocked the app')
    }
    await EnterPINScreen.expectVisible(Timeouts.SCREEN_TRANSITION)

    await EnterPINScreen.fill('pin', TEST_PIN)
    await HomeScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('locks the app after five consecutive wrong PINs', async () => {
    await relaunchApp()
    await selectAccountLandingIfPresent()
    await AccountLandingScreen.tap('primary')
    await EnterPINScreen.expectVisible(Timeouts.SCREEN_TRANSITION)

    // Lockout schedule: 5 consecutive misses → 1-minute lockout. The count reset on the previous
    // checkpoint's successful unlock, so five attempts should suffice; the loop carries headroom
    // for a swallowed entry.
    for (let attempt = 1; attempt <= 6; attempt++) {
      await EnterPINScreen.fill('pin', WRONG_TEST_PIN)
      // Let the app answer before typing again. It locks the field while it checks a PIN (about 2s on
      // Sauce's Android devices), and a PIN typed into the locked field is never counted. Typing clears
      // the last rejection, so one found here belongs to this attempt.
      const answer = await probeAnyScreen(
        { locked: LockoutScreen, rejected: isPinRejected },
        Timeouts.SCREEN_TRANSITION
      )
      if (answer === 'locked') {
        break
      }
    }
    await LockoutScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('asks before removing the account from the lockout screen', async () => {
    // Remove account is the Lockout screen's only button, and the account is usable again once the
    // lock ends, so one stray tap must not remove it: the button opens the confirmation Settings
    // uses, and header Back cancels. The lock is measured against the clock, so this detour costs the
    // next checkpoint nothing; unlocking there with the PIN is what proves the account survived.
    await LockoutScreen.tapToReach('primary', RemoveAccountConfirmScreen)
    await RemoveAccountConfirmScreen.back.tap() // header Back = cancel
    await LockoutScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('auto-unlocks itself when the lockout countdown runs out', async () => {
    // Nothing is tapped — the wait IS the assertion. The Lockout screen counts the lock down and,
    // at zero, opens EnterPIN over AccountLanding.
    // `isPresent` polls without the scroll-retry `expectVisible` would waste here.
    assert.ok(
      await EnterPINScreen.isPresent(Timeouts.LOCKOUT_AUTO_UNLOCK),
      'the lockout did not release itself to EnterPIN within the countdown window'
    )
    await EnterPINScreen.fill('pin', TEST_PIN)
    await HomeScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('shortens auto-lock and survives a background inside the timeout', async () => {
    // Distinct from the inactivity timer the settings journey covers: backgrounding CLEARS that timer
    // and the foreground handler compares elapsed time instead. Shorten the timeout first — the
    // 5-minute default would need a 5-minute background.
    await HomeScreen.tap('menu')
    await SettingsScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
    await SettingsScreen.link('autoLock')
    await AutoLockScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
    await AutoLockScreen.link('time1') // saved immediately on tap; the activity context re-arms live
    await AutoLockScreen.back.tap()
    await SettingsScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
    await SettingsScreen.back.tap()
    await HomeScreen.expectVisible(Timeouts.SCREEN_TRANSITION)

    // The control for the checkpoint below: a short background must NOT lock, and landing back on
    // Home proves the app was RESUMED rather than relaunched — a relaunch reaches the unlock screen
    // anyway, which would let the next checkpoint pass without proving anything.
    await backgroundAppFor(BACKGROUND_NO_LOCK_SECONDS)
    await HomeScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('locks on return from a long background and re-unlocks with the PIN (terminal)', async () => {
    // Straight after the control, so the foreground gap stays seconds long: idle a minute here and
    // the inactivity timer fires first, proving the wrong branch.
    await backgroundAppFor(BACKGROUND_LOCK_SECONDS)

    // Coming back logs the user out, so RootStack swaps to AuthStack and the normal spine applies.
    await unlockWithPin(TEST_PIN)
  })
})
