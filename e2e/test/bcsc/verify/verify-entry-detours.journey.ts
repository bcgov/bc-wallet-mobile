import assert from 'node:assert/strict'
import { Timeouts } from '../../../src/constants.js'
import { completeOnboarding } from '../../../src/flows/onboarding.js'
import { chooseAddAccount, enterSerialManually, startVerification } from '../../../src/flows/verify.js'
import { dismissSystemAlert } from '../../../src/helpers/alerts.js'
import { BaseScreen } from '../../../src/screens/core/BaseScreen.js'
import {
  AccountSetupScreen,
  CardScanningErrorScreen,
  DualIdentificationRequiredScreen,
  EnterBirthdateScreen,
  IdentitySelectionScreen,
  ManualSerialScreen,
  ScanSerialScreen,
  TransferAccountInstructionsScreen,
  VerifyWebViewScreen,
} from '../../../src/screens/verify.js'
import { getTestUser, setTestUser } from '../../../src/support/context.js'
import { arrangeTestUser } from '../../../src/support/identity.js'

/** Engine handle for the one screen anchored on visible copy (EvidenceTypeList has no container testID). */
const engine = new BaseScreen()
/** A valid-format birthdate that does NOT match the photo card, to force the CSN/birthdate mismatch. */
const MISMATCH_DOB = '19800101'
/** Shorter than the serial schema's 3-character minimum, so it trips the format rule rather than the empty one. */
const TOO_SHORT_SERIAL = 'AB'
/** ManualSerial's two reachable inline errors — asserted verbatim, as only the message tells them apart. */
const EMPTY_SERIAL_ERROR = 'Required'
const SERIAL_FORMAT_ERROR = 'Enter a valid card serial number'

/**
 * Verify journey: entry detours — the cheap, no-verification-completed browse of the verify entry
 * stack (the detours formerly bundled into the monolithic SetupSteps-anchored interaction-sweep spec).
 * One `it` per detour so a failure isolates to that detour (mocha bail skips the rest of THIS file; other
 * journeys still run). Backend traffic is limited to the terms fetch, the accepted-documents webview, and
 * ONE deliberate mismatched-serial authorize (a real CSN + a wrong birthdate) that fails fast into the
 * CardScanningError screen — no verification is ever completed here.
 *
 * Structure avoids ambiguous back-navigation: the AccountSetup detour is a self-contained round-trip;
 * the serial branch backs out through its push stack (ManualSerial → ScanSerial → IdentitySelection);
 * the Other-ID branch chains FORWARD (DualId webview → EvidenceTypeList) with no deep back-out.
 *
 * The camera permission is REFUSED at the first ScanSerial, which is why that checkpoint comes first on
 * the serial branch: the answer is one-way within a session (iOS never re-prompts), so a grant earlier
 * would make the refused body unreachable. It costs the later checkpoints nothing — `EnterManually`
 * renders in both bodies — which is also why this now runs on both platforms rather than iOS only.
 *
 * Anchors + navigation verified against app source (main): AccountSetup Add/Transfer
 * (AddAccount/TransferAccount → TransferAccountInstructions), TransferInstructions `ScanQRCode`,
 * IdentitySelection Scan/OtherID (→ ScanSerial / DualIdentificationRequired), ScanSerial `EnterManually`
 * (PUSHES ManualSerial), DualId `SeeAcceptedID` → VerifyWebView and `Continue` → EvidenceTypeList, and
 * the shared header `Back` (the progress-header screens keep the default headerLeft). Two things were
 * deliberately left out because they don't exist on this path: the help-menu 'Learn more' webview (its
 * ListButton has no testID and a non-breaking-space a11y label — the seeAcceptedId round-trip already
 * covers an in-app webview) and EvidenceTypeList 'Show more options' (renders only for the non-photo
 * BCSC path, `photoFilter==='photo'`, not the non-BCSC first-ID list — it belongs to the non-photo
 * card journey).
 */
describe('Verify journey: entry detours', () => {
  before(async () => {
    setTestUser(await arrangeTestUser('photo'))
  })

  it('onboards to the verify prompt', async () => {
    await completeOnboarding()
  })

  it('continues into verification onto the account setup choice', async () => {
    await startVerification()
    await AccountSetupScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('browses the transfer-account detour and backs out', async () => {
    await AccountSetupScreen.tap('secondary') // TransferAccount → TransferAccountInstructions
    await TransferAccountInstructionsScreen.expectVisible(Timeouts.SCREEN_TRANSITION) // ScanQRCode button
    // tapToReach, not back.tap(): the header Back id survives the pop, and a tap the physical device
    // swallows mid-transition would otherwise leave the journey on this screen.
    await TransferAccountInstructionsScreen.tapToReach('back', AccountSetupScreen)
  })

  it('enters Add Account and reaches identity selection', async () => {
    await chooseAddAccount()
    await IdentitySelectionScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('offers manual entry when the camera permission is refused', async () => {
    await IdentitySelectionScreen.tapToNavigate('primary') // Scan → ScanSerial (auto-requests the camera)
    // Refusing is a one-way door for the session (iOS never re-prompts), so it must be the first thing
    // the camera screen is asked.
    await dismissSystemAlert(Timeouts.SCREEN_TRANSITION)
    // `self` cannot tell the two bodies apart — EnterManually renders in both — while `openSettings`
    // exists only in the refused one. Never tapped: it exits to the OS settings app.
    await ScanSerialScreen.waitFor('openSettings', Timeouts.SCREEN_TRANSITION)
    await ScanSerialScreen.tapToNavigate('primary') // EnterManually (pushes ManualSerial)
    await ManualSerialScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })

  it('rejects an empty and a malformed serial with inline errors', async () => {
    // Continue is always enabled here — validation runs on press, so both cases are a press away.
    await ManualSerialScreen.tapWhenEnabled('primary') // empty field
    assert.equal(await ManualSerialScreen.read('error'), EMPTY_SERIAL_ERROR)

    await ManualSerialScreen.fill('serial', TOO_SHORT_SERIAL, { tapFirst: true })
    await engine.dismissKeyboard()
    await ManualSerialScreen.tapWhenEnabled('primary')
    assert.equal(await ManualSerialScreen.read('error'), SERIAL_FORMAT_ERROR)
    // The schema's third rule — over 15 characters — is unreachable: the input sets maxLength 15.
  })

  it('backs out of the serial branch to identity selection', async () => {
    // Both hops were pushes, so back out twice: ManualSerial → ScanSerial → IdentitySelection.
    await ManualSerialScreen.tapToReach('back', ScanSerialScreen)
    await ScanSerialScreen.tapToReach('back', IdentitySelectionScreen)
  })

  it('sends a mismatched serial + birthdate to Card Scanning Error, which offers manual entry', async () => {
    // The one backend authorize on this journey: a REAL card serial + a deliberately WRONG birthdate.
    // The backend answers `card_not_found`, which EnterBirthdate routes to CardScanningError.
    await enterSerialManually(getTestUser()) // real serial → EnterBirthdate (accepts the camera if re-prompted)
    await EnterBirthdateScreen.fill('birthdate', MISMATCH_DOB, { tapFirst: true })
    await engine.dismissKeyboard()
    await EnterBirthdateScreen.tapWhenEnabled('primary') // authorizeDevice → card_not_found
    await CardScanningErrorScreen.expectVisible(Timeouts.SCREEN_TRANSITION) // ScanAgain marker

    // Enter manually rebuilds the stack on the scanner already in it: ManualSerial sits on ScanSerial,
    // with this screen and EnterBirthdate gone.
    await CardScanningErrorScreen.linkToReach('enterManually', ManualSerialScreen)
  })

  it('backs out of manual entry to the scanner, then to identity selection', async () => {
    // Back lands on ScanSerial, not CardScanningError or EnterBirthdate: both were dropped. Which body
    // it shows depends on the camera answer — Android re-prompts after one refusal, and
    // `enterSerialManually` accepts — so only the screen is asserted, never `openSettings`.
    await ManualSerialScreen.tapToReach('back', ScanSerialScreen)
    // One more back reaches IdentitySelection, so nothing else was left between the two.
    await ScanSerialScreen.tapToReach('back', IdentitySelectionScreen)
  })

  it('opens the Other-ID accepted-documents webview and returns', async () => {
    await IdentitySelectionScreen.tap('secondary') // OtherID → DualIdentificationRequired
    // DualId's only CTA is the generic Continue, so anchor on its `seeAcceptedId` link testID (which is
    // also the webview trigger) rather than the heading copy.
    await DualIdentificationRequiredScreen.waitFor('seeAcceptedId', Timeouts.SCREEN_TRANSITION)
    await DualIdentificationRequiredScreen.link('seeAcceptedId') // → VerifyWebView
    await driver.pause(Timeouts.BROWSER_HANDOFF_PAUSE_MS)
    await VerifyWebViewScreen.back.tap()
    await DualIdentificationRequiredScreen.waitFor('seeAcceptedId', Timeouts.SCREEN_TRANSITION)
  })

  it('continues into the non-BCSC evidence-type list (first ID)', async () => {
    // Chains forward from DualIdentificationRequired (still shown from the previous checkpoint).
    await DualIdentificationRequiredScreen.tap('primary') // Continue → EvidenceTypeList (NonBCSC first ID)
    // No container testID here; confirm arrival by the plain-text heading (regular spaces, unlike the
    // menu's a11y labels, so findByText matches).
    const listHeading = await engine.findByText('Choose your first ID')
    await listHeading.waitForDisplayed({ timeout: Timeouts.SCREEN_TRANSITION })
  })
})
