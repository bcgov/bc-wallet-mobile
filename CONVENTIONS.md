# Conventions

Engineering and design conventions for bc-wallet-mobile. Add an entry here when a pattern is established or an approach is explicitly chosen over an alternative.

---

## UI Feedback: Use Banner Messages, Not Toast Notifications

Use banner messages (inline, persistent contextual alerts) instead of toast notifications for user feedback.

**Why:** Banners are more accessible, remain visible until dismissed, and fit better within screen flows than transient toasts which can be missed or obscure content.

## UI Interaction: Allow users to access screens before async resources are ready

Where possible, users should be able to access screens or tools before async resources
(e.g. wallet initialization) are ready. Rather than blocking navigation, show a banner
message or text on the screen itself informing the user that the feature isn't available yet and to try again shortly.

## Alerts and error modals: one in-app modal, one at a time

Raise alerts with `emitAlert` and errors with `emitErrorModal` (`useErrorAlert`), never `Alert.alert`. Both
render in `BCSCAlertModal`, the app's one overlay modal: an error uses `ErrorInfoCard` (red "!"), an alert
`AlertCard` (blue "i"), and both are built on `ModalCard`. Only one shows at a time: an error takes
priority, and an alert raised meanwhile shows once the error is dismissed. Tapping outside or Android back
closes an error. An alert closes only from one of its buttons, since it asks for a decision, as a native
alert does. Close any other
React Native `Modal` (the help menu, a sheet) before raising one, the way the help menu opens Report a
problem only after it has closed.

**Why:** a native alert can't be read or dismissed from JS, so it stacked on top of the error modal (a camera
error and a "Recording interrupted" alert at once) and couldn't match the app's look. iOS won't present a
second React Native `Modal` while another is on screen, so an alert raised from inside one may never show.

## Waiting screens

BCSC loading overlays, video submission, video-call waits, and transfer-scan processing use the shared `WaitingScreenContent`
and `BCAnimatedLoadingIcon`. Center the illustration in the safe-area viewport,
with the heading between the optional status row and illustration. Allow scrolling
for larger text and short screens.
Place optional supporting text below the illustration so delayed feedback does not
change the heading/status layout. Use secondary buttons for waiting-screen Cancel
actions; the feature owns cancellation and navigation.

Use explicit workflow stages for progress; omit the bar when progress is unknown.
Startup has no progress bar until it exposes meaningful completed stages. Video submission
advances through preparation, upload, and finalization. Progress does not introduce a delay
before leaving the screen.
Video-call setup advances from 0% during evidence upload to 25% during session
creation and 50% while connecting, then holds at 75% while waiting for an agent.
These positions represent stages, not elapsed time or upload bytes. The waiting
view ends when the call starts. Longer-wait feedback uses an independent timeout
per attempt and does not advance the bar.
Keep waiting-screen colors in the theme and follow the
[style guide](https://www.figma.com/design/GhRluKzTmhtGAjTrYZWSE4/BCSC-Style-Guide?node-id=5143-5507).

Hidden loading views must not run animations. Concurrent operations own separate
loading tokens; the overlay stays visible until all tokens are released.
Releasing a token the overlay has shown takes effect one commit late: the commit the release lands in
still renders beneath the overlay, and the drop is flushed before that commit paints. A route change
dispatched in the same continuation as the release (a `handleSuccessfulAuth` caller that waits under the
overlay: the device-auth prompts) is therefore decided as a cut and the stack it mounts extends the overlay. With automatic batching the release would
otherwise land in the same commit as the dispatch and reveal the screen the overlay had hidden as the
first frame of a slide. A token released before it was shown is dropped at once.
A phase stack's own loading state (MainStack's account load and system-check gate) extends an
overlay that is already up when the stack mounts, raises it when the root cut to the stack (nothing
slides then, so the waiting screen shows at once), and otherwise stays inside the stack's card: a
plain backdrop that becomes the waiting screen only once the wait outlasts the root slide. It never
raises the global overlay in a card the root slides in, which blanked the whole app for the first
frames of every slide into Home.
Both waits belong to the session, not the stack: `BCSCAccountProvider` and `SystemCheckSessionProvider`
are mounted above the root's route, so a stack that mounts again in the same session (verify → main and
back) finds the account loaded and its checks settled, and its first frame is the screen itself. Home
waits on the session's first entry, and only on the account load and on a check batch that can change
the Home card: an unverified user's request checks (`decidesHomeCard` in `useCreateSystemChecks`), and,
when Home opens under the global overlay (a cold start, or the root's cut to a verified user's first
Home), a verified user's id-token checks, which deactivate a card IAS has expired since the last session.
That wait holds up no slide, as the waiting screen is already showing. Which
request check applies is decided once, by `getVerificationRequestCheck` (`state/verification/`), and its
batch is recorded per request (the request ID, or the device authorization's expiry, never the codes), so
the first Home after a request made during the session waits once more, for that request's outcome.
A batch starts only as the stack mounts: a key that changes under a mounted Home (a cancelled request
cleared there, a transfer QR scanned) is left to the next mount, so no check runs under a flow mid-step.
Any other batch, such as the Terms of Use fetch after a fresh skip or the id-token-backed checks after
verifying mid-session, resolves after Home has painted, so a slide into Home carries Home rather than a
blank card.
The global overlay is raised only around work that will actually wait, such as a network round trip,
never around a check that usually resolves at once: it hides the whole navigator, so an overlay that
goes up and comes down within a frame or two flashes the loading screen. `AccountSetupScreen` checks
the registration service's `isRegistered` before it waits on `ensureRegistered`, and `runDeviceAuth`
checks device-auth availability before it raises the overlay for the OS prompt, for this reason.
A wait that ends with a navigation inside a stack (a push, `goBack` or `pop`) stays inside the card
instead: a spinner on the pressed button or beneath the input, with the inputs locked and the button
disabled (`disabled={loading}`, so it greys out and ignores further taps), so the slide starts from the
screen the user is looking at rather than from one the overlay had just hidden.
Account Setup's device registration, Manual Pairing's code check and the Change PIN forms wait this
way. Back and the tab bar stay live during an in-card wait, so the completion checks
`navigation.isFocused()` before it navigates. The exception is a navigation that is the only report of
what the wait already did: Manual Pairing's confirmation is shown even to a user who left, as the server
approved the login when it accepted the code. A wait that ends in a root phase swap stays on the button
the same way: Enter PIN's unlock, which for an unverified user is local work done within a few frames,
and Create PIN. The root then slides from the PIN screen, and the button keeps spinning while it slides
out; a verified user's first Home is cut instead, as it still waits for the account ("Root phase
transitions"). The overlay remains the tool for the device-auth prompts, where it is the backdrop of the
OS dialog and the swap after it is cut beneath it, and for a wait that navigates nowhere.
Video-call setup and video submission use `CancellableWaitingScreen` to reveal Cancel
after 10 seconds without fading or shifting content (#4513). It keeps Cancel hidden
from accessibility until available, then disables it for good once pressed so repeated
taps cannot cancel twice. Video-call setup also shows its longer-wait message at that threshold;
cancelling stops setup and returns to Start Video Call. Video submission preserves its
existing cancellation destination: verification-method selection (#4585).
When video submission fails after its automatic retries, Try again appears above Cancel and both show at
once, without the 10-second delay; Cancel stays while a retry runs. Try again resends only the uploads that
didn't finish (#4826).
Startup and post-call verification checks have no Cancel control. Post-call checks
show the existing verification message without a progress bar.

## Skeleton loading: the frame of the real content, pulsing only its fills

Where a short first load is replaced by content whose layout is known, show a skeleton of that layout
rather than a spinner. The Wallet tab shows `CredentialListSkeleton` until the agent has started and the
stored credentials have loaded (#4741), following the
[style guide](https://www.figma.com/design/Npt3lfaWT9oU4N4KBwhB1p/BCSC-Style-Guide?node-id=0-4032).

- The frame (list margins, stripe, logo tile, padding, minimum height) uses the same screen-relative
  sizes as the live credential card, so a card does not move when it replaces its placeholder. Bifold
  does not export those sizes; `getCredentialCardFrame` mirrors them, so check it when Bifold is
  upgraded. The bars inside the card and the shadows follow the style guide instead.
- Only the grey fills pulse (opacity 1 to 0.4 and back over 2 seconds). The card and logo tile stay
  solid: an elevated view that fades shows its own shadow through itself on Android.
- The pulse is one looped native timing with an interpolated opacity, as in `BCAnimatedLoadingIcon`.
  A looped `Animated.sequence` restarts from JavaScript every cycle and stalls while start-up work
  holds that thread, which is exactly when a skeleton is on screen.
- Waits that follow each other share one skeleton. A single gate decides failed, loading or ready
  (`CredentialsReadyGate`) so the pulse never restarts between them.
- Like any loading view it stops animating while hidden: pass `active`, from `useIsFocused` in a tab.
- A skeleton is one screen-reader element ("Loading...", busy) with its blocks hidden from assistive
  technology.
- The fill colour is design-fixed (`SKELETON_FILL_COLOR`), like the banner colours.

**Why:** the Wallet tab showed two identical spinners one after the other, which said nothing about
what was loading and made the swap to the cards abrupt.

## Submits: one run per request, however many screens mount

A screen that submits on mount (the send-video `UploadingScreen`) keeps its in-flight run in a
module-level single-flight record (like `useVideoPrompts`), keyed by request id. A second instance
of the screen joins the run instead of starting another, so the user sees its outcome once. A
button that hands a flow to such a screen through a `reset` also refuses a second press itself,
because `reset` with key-less routes mounts a fresh instance every time.

**Why:** a double tap on "Use Video" mounted two upload screens and submitted the same verification
request twice; IAS rejected the second as a duplicate (500) after the first had gone through, so the
user saw a server error over "Successfully sent" (#4928). Bifold's `Button` only swallows presses
while the handler is running, which a synchronous handler never is.

## Test IDs: Register the key, then reference it

Never pass a string literal to `testIdWithKey`. Add the key to `app/src/test-ids/registry.ts` under
the screen that renders it, then reference it: `testIdWithKey(TestIds.main.settings.help)`. The same
applies to a `testIDKey` prop. eslint rejects literals in both positions.

Dynamic ids compose from a registry stem rather than an inline prefix —
``testIdWithKey(`${TestIds.main.services.serviceRowPrefix}${title}`)``.

**Why:** the e2e suite imports the same file, so a rename is one edit and a key an e2e descriptor
still uses cannot be deleted without failing `tsc` in PR CI — instead of surfacing minutes into a
Sauce run behind an app build. A jest check also fails on a key added with no call site, or a call
site removed while the key lingers.

**Note:** a few ids are emitted from a translated label (`ActionScreenLayout`,
`BulletedInstructionsScreen`) or from server data, so no key can be passed. Those are listed in the
registry test's `KNOWN_UNREFERENCED` with the reason; don't add to that list to silence a failure
without one.

## Cameras: outputs belong to one camera mount

Create camera outputs (`usePhotoOutput`, `useBarcodeScannerOutput`, …) in the component that renders
the `<Camera>`, or in a wrapper that mounts and unmounts with it, like `EvidenceCamera` in
`EvidenceCaptureScreen`. Never create them in a parent that outlives the camera and hands them to its
next mount.

**Why:** every `<Camera>` mount creates a new capture session, and on iOS a session given an earlier
session's outputs never starts or crashes the app. Keeping one camera mounted and pausing it with
`isActive` instead was tried and rejected: on Android the paused preview failed to restart.

## Cameras: an interrupted or stopped camera is not a broken one

Pass `useCameraInterruption` to every `<Camera>` and render `CameraInterruptedOverlay` while it
reports an interruption. Only allow photo capture while the session has started and isn't
interrupted. A capture that still loses that race (`isCameraNotReadyCaptureError`) gets an inline
"try again" notice, not the camera error modal; a second one in a row gets the modal. Wait out a
single recoverable runtime error with `useRecoverableCameraError` before failing over. Pass the
screen's camera error handler to `useCameraNotReadyTimeout`, so a camera that stays unstarted or
interrupted for 8 seconds still reaches the error modal (camera screens have no help menu, so that
modal is the user's only way to report). To see these states without a failing camera, follow the
"Note: ... to simulate camera errors" comments in `MaskedCamera.tsx` and `useCameraRecovery.ts`,
then switch on the dev-only flags in `app/src/bcsc-theme/hooks/useCameraEventSimulation.ts`.

**Why:** VisionCamera v5 reports a camera held by another app as an interruption that CameraX retries,
not as an error, and iOS restarts the session after a media services reset (our patch). Without
this the preview sits black with no explanation, or the user sees "camera broken" for a camera that
is about to come back.

## Large text: every screen works at the OS's largest font size

The theme caps text at `maxFontSizeMultiplier` (2x, the WCAG 1.4.4 floor); only text that goes through
it is capped. In `bcsc-theme`, render text with `ThemedText` (lint rejects `Text` from React Native), and
give `TextInput` and `Animated.Text` the theme's `maxFontSizeMultiplier` (lint requires the prop). Lay
screens out so text can grow:

- Text beside something else (an icon, a value, a button) gets `flexShrink: 1`, or `flex: 1` when it
  should fill the row; label and value pairs wrap with `flexWrap: 'wrap'` on the row.
- A box around text has a `minHeight`, not a `height`. Fixed boxes that cannot grow (PIN and pairing
  code cells, a 40pt avatar initial, the tab bar badge) cap their text at 1x on purpose, like `PINInput`.
- Screens scroll (`ScreenWrapper` default). Notification banners are part of the scroll content, so a
  tall banner does not pin the page below it off-screen.
- Rows that no longer fit side by side flip to a column from `fontScale >= 1.5` (`AccountDetailsScreen`).

Jest already renders at the cap (`fontScale: 2`); check new screens on a device or simulator at the
largest accessibility size as well (iOS `xcrun simctl ui booted content_size accessibility-extra-extra-extra-large`,
Android `adb shell settings put system font_scale 2.0`).

**Why:** at the largest iOS accessibility size uncapped text is 3.57x and translucent overlays, fixed heights
and non-shrinking row text clipped or hid content across the verification flows (#4401).

## Cameras: text and controls sit beside the preview, not on it

Lay a camera screen out as a column: text bar, preview, controls. The preview takes the remaining height
(`flex: 1`, `overflow: 'hidden'`, VisionCamera's default `cover`), so long text shrinks the preview instead
of covering it. Draw a mask (the selfie oval, the ID-card cutout, the QR reticle) from the preview box
measured with `onLayout`, with the window only as the first-render stand-in; keep the shape's geometry a
pure, tested function. Controls that appear later (the recording controls after the countdown) are laid out
from the start and revealed with opacity and `pointerEvents`, as the waiting screens do with Cancel, so the
preview does not resize. Side-by-side controls get a vertical `hitSlop` only; a horizontal one steals taps
from the neighbour. Scan zones are fractions of the camera's own container, which is the measured preview
box, so they need no change. The photo, video and barcode outputs are independent of the preview box.

**Why:** overlays sized from the window covered the face oval, the card cutout and most of the preview at
large OS font sizes (#4401).

## Cameras: a missing camera is not a missing permission

When `useCameraDevice` finds no camera, render `CameraIssue` (`app/src/bcsc-theme/components/CameraIssue.tsx`)
in place of the preview, with a title and a description that say what is wrong. Keep `PermissionDisabled` for
a denied permission only. The screen keeps its way out: the card scan screen keeps "Enter manually" (and adds
Try again after a camera failure) in `ScanSerialScreenWrapper`, and the headerless photo and video screens turn
the stack header on (`headerShown: !device`) so the user can go back. Runtime camera errors on the photo and
video screens still go to the error modal (see above). A permission request that throws is not a denial either:
when `useAutoRequestPermission` reports `requestFailed`, render
`<CameraIssue type={CameraIssueType.PermissionFailed} />` (inside `ScanSerialScreenWrapper` on the card scan
screen), and the user goes back and opens the camera again (#5312). The photo and video routes carry their
progress header hidden, and the screen turns it on for a camera issue.

**Why:** a phone without a usable rear camera showed "Camera permission required" with permission granted, or
a generic error that took "Enter manually" with it (#5030).

## Recording: an inactive app is not a user who left

During the video countdown, act on an `inactive` app state only if it lasts until the countdown ends.
Act on `background` at once, and on either once a recording has started.

**Why:** iOS reports `inactive` for a system prompt dismissing (the microphone permission is asked on
the recording screen), Control Center, and on iOS 26+ a spare resign/activate pair after either.
Treating it as leaving the app sent every first-time sender back to the instructions the moment the
countdown began.

## Buttons: loading spinner follows the label

The spinner inside a `Button` takes the button's resolved label colour (including the disabled
colour), is 24px, and sits left of the label with `Spacing.sm` between them. It comes from Bifold's
`ButtonLoading` (`animatedComponents.ButtonLoading`) rendered as a `Button` child; don't hand-roll a
spinner inside a button.

**Why:** `ButtonLoading` used a fixed grey, which was unreadable on a blue Primary button. Bifold 3.1.3
lets `Button` hand its label colour to the spinner, so every button type and theme stays legible
without per-screen colour props (#4743).

## Mediator: MEDIATOR_URL wins only when it changes

The build's `MEDIATOR_URL` is the default mediator. On load, a changed URL (a new build) replaces the
previous default and moves installs that were on it; a mediator picked in developer mode stays
selected either way, so switching survives restarts and upgrades. The URL last reconciled with is
recorded in local storage, and an install without a record starts over from the build's URL.
BC Wallet switches through Bifold's Configure mediator screen (sign-out, agent restart); BC Services
Card switches in place from its Developer screen (default mediator and message pickup move on the
live agent, the device token follows, and a failed switch puts the previous mediator back).
Connections made before a switch keep routing through their original mediator, which is no longer
picked up from, the same as after an agent restart.

A switch connects to the mediator directly and sends the wallet's label with the invitation: Credo 0.7
applies no agent-wide label to connections (the `label` given to `Agent` is ignored), and a DID Exchange
request without one fails validation before it leaves the device. A connection found incomplete when a
switch starts is the leftover of an attempt that never finished; it is discarded and made again, so one
failed switch cannot block that mediator for good. Switches run one after another in the service, not
the picker: a switch outlives the picker when the user leaves mid-handshake, and one started on return
waits instead of discarding the connection the first is completing. A mediator that is not in use can
be removed from the picker (`REMOVE_AVAILABLE_MEDIATOR`); the build's mediator stays, as the next launch
would restore it. The picker consumes its scanned-invitation param once handled, or a removal would bring
the mediator back from the route. A `ListButton` row is one accessibility element, so a control nested in
it (the remove button) is also offered as an accessibility action on the row.

**Why:** Always forcing `MEDIATOR_URL` silently disabled developer-mode mediator switching (the
selection reverted on the next launch), while never forcing it kept an upgraded app on a retired
mediator. The first in-place switch (#4876) sent no label, so every switch failed and left a half-made
connection behind that would have stalled the next attempt.

## Settings: rows are decided before the first render

Facts that decide whether a settings row exists, such as the account security method behind
"Change PIN", live in secure state (`store.bcscSecure`): hydrated from the native account record at
unlock and updated wherever the user changes them. A screen reads them synchronously through their
store hook (`useAppSecurity` for the security method); it never reads them natively on focus and
re-renders, and a row whose gate is still unknown stays hidden.

**Why:** the settings sections animate layout changes (`LinearTransition`), so a row that appears or
disappears after mount slides every row below it. "Change PIN" rendered on a default and was dropped
once the native read reported device auth, so the whole list jumped on every open of Settings.

## Touch targets: `hitSlop` never reaches another control

Give a small control a 44dp box for its target, and point `hitSlop` only at empty space: zero every edge
that faces another control. The settings section chevrons, stacked between rows, keep only left and right
(`{ ...hitSlop, top: 0, bottom: 0 }`); the profile card's edit pencil, with the account name on its left and
a chevron below, keeps only top and right (`{ ...hitSlop, left: 0, bottom: 0 }`).

**Why:** on Android a `hitSlop` reaches past the control's parent and takes taps from any control rendered
before it. The settings section chevrons' 44dp slop covered the profile card's edit pencil, so tapping the
pencil collapsed the Features section instead of opening the nickname editor.

## Android: the JS runtime outlives the Activity

To leave the app on Android, use `moveAppToBackground`, not `BackHandler.exitApp`. Hardware back can still
finish the Activity, so anything that reads launch data (`getInitialURL`, `getInitialNotification`) must read
it again on every mount and skip what it already handled. Module-level state survives the remount, so a
"run once" guard around these reads drops the link or notification that started the new Activity.
`getInitialNotification` also needs a resumed Activity, or it silently resolves `null`.

**Why:** `exitApp` finished the Activity for a browser-launched task but left the process alive. The next link
or notification tap created a new Activity, which fires no `onNewIntent`, so logins after the first were lost.

## Android: a tab header's shadow needs the scene container as its parent

A tab navigator that renders its header with `createTabHeader` passes `TAB_SCENE_CONTAINER_STYLE` as
`sceneContainerStyle`. It makes the scene container a stacking context, so the header stays mounted inside
it. The same goes for any elevated view whose shadow must fall outside its own parent: it needs a React
Native view above that parent, large enough to hold the shadow.

**Why:** Android draws an elevation shadow through the view's parent and cuts it at that parent's bounds
when the parent sits in a native container that clips its children, as react-native-screens' `Screen` does.
The scene container has only a background colour, so React Native flattened it and mounted the header's
background straight under that `Screen`. The main tabs and the QR scanner had no header shadow on Android
while iOS showed one.

## Verification flow exits: first-time vs deferred verifiers

The onboarding "Verify your account" prompt decides who may leave the verify flow, through the persisted
`bcsc.verificationSkipped` flag: while the account is unverified only the prompt writes it, and finishing
verification sets it to `true` so a later renewal re-enters as a deferred verifier (`useVerificationExitPolicy`):

- **First-time verifier** (Continue at the prompt, or a v3 upgrade mid-verification): the flow is their whole
  app. The help menu has no "Back to home", the back arrow at the beginning of the stack `replace`s onto the
  prompt (which has no arrow and swallows Android back), and the post-submit screen continues to the pending
  review. Skip on the prompt is the one way to Home and makes them deferred.
- **Deferred verifier** (Skip at some point, re-entering from the Home card): keeps every exit, progress
  kept. Developer mode shows "Back to home" to everyone; arrows ignore it.
- **A submitted request is the exception for both**: the pending review's back arrow leaves for Home whoever
  the verifier is, because that wait is on an agent and not on the user (#4968). The screen carries no manual
  check — Home's pending card is where a user asks for a fresh status, and the way back in — and picks the
  decision up itself (focus, foreground, the review push) for a user who stays on it.

Rules that keep this consistent:

- `useLeaveVerification` is the only way out of the flow. Never navigate to Home from a verify screen.
- `createVerifyHeaderBackButton` (`components/VerifyHeaderBackButton.tsx`) is the single owner of Android
  hardware back on a verify screen that shows a header: every route that can be a resumed initial route
  uses it, including arrow-less ones (hidden behind the settings button on method selection), so hardware
  back never falls through to the OS. Hide it with `hidden`; don't register a second `BackHandler` on the
  screen (RN runs the newest handler first, so two owners race). Screens with `headerShown: false` own
  their own.
- Gate help-menu rows in the factory (`createVerifyHelpMenuButton`), never inside a row component:
  `ListButtonGroup` positions every element child, so a row rendering `null` still takes a slot.
- From the prompt, `push` the resume step; never `replace` the prompt away. A screen that `replace`s back onto
  the prompt relies on its `animationTypeForReplace: 'pop'`.
- RootStack never remounts on a factory reset or a lock, so its once-per-session routing state (prompt
  answered, resume evaluated) is reset when `hasAccount` or `didAuthenticate` turns false: removing the
  account and onboarding again offers the prompt like a fresh install, and an unlock resumes a started
  verification like a relaunch does (the lock clears the secure state, in-progress status included).

**Why:** many people install the app only to verify their BC Services Card; an unverified Home is a dead end
for them and was causing abandoned verifications (#4776). The two kinds are told apart by the prompt answer
alone because starting from the Home card must not turn a skipper into a first-time verifier.

## Error reports: record where and when a flow failed

Wrap each step of a multi-step flow with `trackFailureSteps` (`errors/failureContext.ts`), and pass the
resulting error to the alert. For a single failure outside a flow, use `createFailureError`.

- Never call a catch-all alert without an error, or the report can't say what failed.
- Name flows and steps with short, fixed names such as `quick_login` and `sign_jwt`. Never put personal data
  or tokens in them.
- Errors a policy already handled are labeled but never alerted again. Callers still check
  `isHandledAppError`.
- To re-wrap a labeled error for its alert, set it as the `cause` and copy nothing. Reports and analytics
  read `AppError.getChainedContext()` (as does `toJSON()`, for remote logs), which merges context down the cause chain (outer errors win).
- To make a new context field a top-level Loki field, add it to `FLATTENED_APP_ERROR_CONTEXT_KEYS` in
  `report-problem.ts`. Native rejection fields are separate: see below.
- New and changed native rejections use `rejectWithDiagnostics` (bcsc-core, iOS and Android): a fixed
  message (never an error description, which can contain paths), a `site` of `method.stage` named the same
  on both platforms, and status-code `userInfo`. Older methods still call `reject` directly and report only
  a code; migrate a method when you change it. Reports promote the rejection's code and
  `site`, `detail` and `osStatus` from anywhere in the cause chain to `native_*` fields (`nativeErrorFields.ts`);
  other `userInfo` stays in `error_json`. Promote a new `userInfo` key there only when reports filter on it,
  and only scalar status values.

- When something that fails silently could explain a step's failure, pass its health as that step's
  `context`, only on the steps it could explain. Use status codes only, never values: `getPushTokenStatus`
  (placeholder push tokens) and `getAccountReadStatus` from bcsc-core (why `readAccount` resolved null). Call
  `getAccountReadStatus` only after `readAccount` returns null, and never let a diagnostic call replace the
  real failure. `withAccount` already does this: its `AccountNotFoundError` carries the status as `readContext`.

## Derived state: compute it from its inputs, don't store a flag

State that follows from other state is derived on read, never saved as a flag that something has to remember
to set and clear. For store-backed state that means a rule, a selector and a hook, which live together in
`bcsc-theme/state/<domain>/`; `state/` is UI-free and makes no API calls. A domain may also keep its own
storage module there (`state/contacts/pinned-contacts-store.ts`), used only by that domain's hook, so the hook
alone knows where the data lives. A store-backed domain's hook also owns that domain's writes: see "Writes" in
[`docs/guides/derived-state-refactor.md`](docs/guides/derived-state-refactor.md). Facts that live in device
storage owned by one service follow "Facts outside the store" in the same guide. The card expiry phase
(`bcsc-theme/state/account/`) is the example:

- `getAccountPhase` (`account-phase.ts`) is the only definition of "expired" and "expiring soon".
- `selectAccountPhase` (`selectors.ts`) reads its inputs: verification and "card not active" (both through
  `selectVerificationState`), the stored refresh token's expiry (`isRefreshTokenExpired`), and the account's
  `account_expiration_date`.
- `useAccountPhase` re-derives it when the store or the account changes. `useCardStatus` (feature locks) and
  `selectHomeNotice` (Home notices, `bcsc-theme/state/home/`) both read it, so they cannot disagree.
- `getHomeNotice` (`home-notice.ts`) is the only definition of which notice Home shows. `useCustomNotifications`
  only maps its result to a component.
- `getVerificationState` (`bcsc-theme/state/verification/`) is the only definition of "verified", "device verified by
  IAS" and "needs verification". Screens, navigators, Home and system checks read it through `useVerificationState`
  or `selectVerificationState`, never from `bcscSecure.hasCredentialRecord`, `credentialDeactivated`, `inVerifyFlow` or the tokens directly.
- `isCardInactive` (`bcsc-theme/state/verification/card-inactive.ts`) is the only definition of "card not active": the
  credential record read at unlock says cancelled or expired, or the server's event saved with the account details
  (`bcscEvent`) is Expire or Cancel. Details saved before the event was kept fall back to the "Expired by System" reason.
  Card expiry and the verification rule both take it from `selectVerificationState`. A cancelled card is inactive and
  still goes to the device-invalidated screen: the account-change check sends it there.
- `needsFreshStart` (from `getVerificationState`) marks a registration cancelled or expired before setup finished. Home
  shows Start verification for it, the verify stack opens on the setup question, and pressing Start, or Continue on the
  verify prompt, runs the same restart a renewal does (`useRestartVerificationAction`), so a stale review request or video
  is never resumed.

The `unknown` phase (verified, but no usable date and no server signal) shows nothing; a notice is never built
from data that did not load. Expiry is not refreshed at midnight or on foreground; it re-derives on the next
store or account change.

**Why:** the saved `showAccountExpiryNotification` / `showCardRenewalNotification` flags were only written at
startup and cleared by hand, so a failed account load or a missed reset left a stale renewal notice (#4866, #4878).

How to apply this to other state: [`docs/guides/derived-state-refactor.md`](docs/guides/derived-state-refactor.md).

## Rate limits: pause for exactly what the server sends

When the server rate-limits an action, the app waits for the `Retry-After` it sent, never a duration of its own
(`bcsc-theme/state/rate-limit/`, card add first):

- `useRateLimit().recordRateLimit` is the only writer. It stores one absolute ISO time per action in
  `bcsc.rateLimitRetryAt`, and only when `Retry-After` is delay-seconds. With no usable header it stores nothing
  and the action is not paused; the screen shows the untimed copy.
- "Waiting" is derived, never stored: `getRateLimitWait` is the only definition. Check `useRateLimit().getWait`
  immediately before the request, so a stale render cannot let one through.
- Show the wait rounded up to whole minutes ("Try again in N minutes"), never a second-by-second countdown.
  The display hook (`useRateLimitWait`) refreshes once a minute, at the retry time and on app foreground, and the
  screen then says "You can try again now." without navigating. This is deliberate and differs from the card
  expiry phase above, which does not refresh on a timer.
- The wait is persisted best effort, like other `bcsc` fields.

## Server keys: build them in memory, never in the keychain

A server public key (the JWKS entry that verifies the ID token, user info and login challenge, and
encrypts the quick-login hint) becomes an in-memory key: `JWK.jwkToSecKey` → `SecKeyCreateWithData` on
iOS, `convertJWKToRSAPublicKey` → `KeyFactory` on Android. Never store it as a keychain or keystore
item. In `decodePayload` and `decodeLoginChallenge`, `verified: false` means exactly "no key supplied" or
"signature mismatch" (which includes a signature of another key size, on both platforms); a JWK that
cannot become a key rejects with `E_INVALID_JWK`, a verifier that cannot run (unsupported `alg`, a
`SecKeyRawVerify` status other than a mismatch) rejects with `E_JWS_VERIFY_ERROR`, and both messages name
kid/alg/kty only, never key material. iOS `JWK(json:)` requires kid/alg/kty/n/e while Android needs
kty/n/e; a JWKS entry has all of them. On the JS side, wrap a decode rejection with `toDecodeAppError`
(`native-error-map.ts`): those two codes keep their own definitions (ERR_111, ERR_113) and every other
rejection takes the caller's, so the FCM, user-info and ID-token paths all surface them.

**Why:** iOS used to write the server key into the keychain under `com.mcsi.op.<kid>` and read it back
before every signature check; any failure of that round trip returned `false`, which the app reported as
error 2509 "signature does not match payload" with nothing to investigate. Verifying a signature needs no
keychain, and the rejection codes let the next problem report explain itself.

## Device assertions: claims in TypeScript, keys in native code

The quick login token and the pairing code assertion are built by `device-assertions.ts` (`bcsc-theme/utils/`).
TypeScript assembles the claims; native code reads the device values and does the key work, nothing else.

- `getDeviceInfo` returns the device and app values exactly as each platform reads them. `buildDeviceClaims`
  turns them and the push tokens into the device claims, which both tokens carry.
- `signJWT` signs the JSON text it is given, byte for byte, with the newest device key (RS512, the key's ID as
  `kid`). Native code never re-serializes the claims, so the payload is what TypeScript wrote.
- `encryptJWE` encrypts to the server key with each platform's existing algorithms: iOS RSA1_5 +
  A128CBC-HS256, Android RSA-OAEP-256 + A256GCM.
- New device-signed tokens follow the same split. Native `createQuickLoginJWT` and `signPairingCode` stay only
  until the two versions have been compared on a real device; ESLint blocks their import.

**Why:** Swift and Kotlin each assembled the same tokens, and the copies drifted: Android quick login sent a new
random `device_id` every time and no `device_name`, Android pairing left out `app_set_id`, and iOS quick login
left out `has_other_accounts`. One builder gives both tokens the same claims on both platforms.

The session refresh and device code exchange bodies follow the same split, in `token-request-bodies.ts`
(`bcsc-theme/utils/`).

- The form is sent as the raw string, in a fixed parameter order, with no URL encoding. Keep it a template string:
  `URLSearchParams` or an object handed to axios would percent-encode the `urn:` colons the server receives today.
- The assertion's `jti` differs by platform, as it shipped: the vendor ID on iOS (constant per install), a new UUID
  on Android. Align them once IAS confirms nothing depends on it (#4421).

## Registration body: the document in TypeScript, the device key in native code

The dynamic client registration body is built by `registration-body.ts` (`bcsc-theme/utils/`): for the first
registration, nickname updates and key recovery's re-registration. Its `device_info` carries the device claims from
`buildDeviceClaims`, plus the attestation, as an unsigned JWT.

- `getRegistrationKey` is the only native call. It returns the newest device key, the one `signJWT` signs with. It
  generates a key when there is none, and on iOS also when the newest can't be read. It rejects with the E_120_* codes
  registration has always used.
- The key's `n` and `e` keep each platform's encoding: iOS standard base64 with the DER sign byte, Android unpadded
  base64url. IAS stores and echoes them as sent, so compare moduli through `jwk-modulus.ts`, never as strings.
- The `device_info` header keeps each platform's form as well: Android's has `typ: JWT`, iOS's does not.
- Native `getDynamicClientRegistrationBody` stays only until the two versions have been compared on a real device;
  ESLint blocks its import.

**Why:** Swift and Kotlin each assembled the same document, about 150 lines apiece around a few lines of key access.
One builder keeps the platforms from drifting, and keeping each platform's encodings leaves every request IAS receives
as it was.

## Device clock: no token request while it is off

The `Date` header of the status call is the clock check. `ServerStatusProvider` records it on the API client
at startup and on every return to the foreground. A failed check drops the reading; going to the background
drops it too, along with any status fetch still in flight. A token request with no reading runs the check
first, and goes ahead if the check fails or takes longer than `CLOCK_CHECK_MAX_WAIT_MS`, so a slow status call
cannot hold up unlock. The 401 below then catches a clock that is off. While the device clock is five minutes or
more off, the client refuses token requests before sending them, since each carries an assertion stamped by that
clock. An IAS 401
rejecting an assertion for its time stamp (`Assertion Token was issued in the future` or `… is expired`) maps
to `CLOCK_SKEW_ERROR` as well. Both show the clock alert through the global alert policy, and unlock never runs
key recovery for them.

`… is expired` alone does not prove a slow clock: an assertion sent long after it was signed expires too. When
that 401's own `Date` header puts the device within five minutes of the server, the error keeps IAS's code and
unlock recovers as for any other 401. With no usable `Date` header the clock is blamed.

**Why:** with the clock an hour ahead, every token refresh failed with a generic 2111, and unlock took it for
a key problem and ran key recovery. Fixing the clock is the only fix.

## Verification deadlines: confirm a lapsed copy with IAS

The app keeps a copy of the device code's deadline (`deviceCodeExpiresAt`, and the authorization request's
`expiry`), but IAS can move its own without telling the app: approving a request gives the device a new window
to collect its tokens. The copy schedules reminders and says when to ask IAS; it ends a session only when there
is no way to ask.

- A device IAS has issued tokens to has only setup left: the expired-session check does not run for it
  (`isDeviceVerifiedByIas`), and ignores a refusal that lands after the pending-review screen exchanged the code.
- Once the copy lapses, `VerificationSessionExpiredSystemCheck` asks IAS with a request that authenticates with
  the device code, the send-video request's status. Only a 401 ends the session. A 401 blamed on the device
  clock, or no answer, lets the user carry on; the next mount asks again. `useEvidenceService` follows the same
  rule for its own calls: a 401 blamed on the device clock shows the clock alert, not the expired-session modal.
- With no send-video request (before one is made, in person, live call), the lapsed copy stands: the token
  endpoint would exchange the code rather than just check it.

**Why:** users whose send-video request was approved after the copy lapsed were sent to "Verification session
expired", whose only button resets the app, though IAS would still have issued their tokens.

## PIN lockout: one schedule, counted before the PIN is checked

Wrong PINs are counted, and lockouts enforced, in TypeScript, the same on iOS and Android. Native `verifyPIN`
only says whether a PIN is right.

- `getPinLockout` (`bcsc-theme/state/pin-lockout/pin-lockout.ts`) is the only definition of the schedule: 5
  wrong PINs in a row lock PIN entry for 1 minute, 10 for 10 minutes, 15 for 1 hour, then 20 and every 5th
  after it for 1 day. The wrong PIN before each lock comes with a warning.
- `pin-lockout-service.ts` (`bcsc-theme/features/auth/services/`) owns the attempt record, an AsyncStorage key
  of its own (`BCLocalStorageKeys.PinAttempts`), and is the only caller of native `verifyPIN`; ESLint blocks
  the import in the rest of `app/src/bcsc-theme`, apart from `*.test.ts` and `*.test.tsx` files. Check a PIN
  with `verifyPinWithLockout` and read the lock with `readPinLockout`, which works before the app is unlocked.
- The attempt is saved **before** the PIN is checked, so closing the app during a check cannot buy a guess
  that was never counted. If the record cannot be read or saved the PIN is not checked and the unlock fails
  with an error; a lock is never assumed away.
- A correct PIN, a newly set PIN and removing the account clear the count. Waiting out a lock does not: the
  count carries on to the next, longer lock.

**Why:** each platform kept its own schedule and English messages in native code, so the same five wrong PINs
locked iOS for a minute and Android for 30 seconds, and the lock screen copy could not be translated (#4423).

## Device registration: one owner, saved and cleared together

The device registration is the client ID, the issuer and the registration access token. One module owns it,
and the three are saved together and cleared together.

- `device-registration.ts` (`bcsc-theme/services/`) is the only code that reads, saves and clears the
  registration. Hooks reach it through `saveRegistration` and `clearRegistration` in `useTokens`, which also
  keep the token in app state. ESLint blocks native `setRegistration` and `clearRegistration`, and direct
  `getToken`, `getTokenWithDiagnostics`, `setToken` or `deleteToken` calls that pass `TokenType.Registration`,
  everywhere else in `app/src`, apart from `*.test.ts` and `*.test.tsx` files.
- A registration the server returns (create, update, or a rotated token) is saved with one native call. It
  writes the token first, then the client ID and issuer; if the second write fails the first is put back, so a
  failed save leaves the previous registration in place.
- `setAccount` saves the issuer, security method and nickname. It cannot change the client ID. An account
  that has not registered has no `clientID`; the native record keeps an empty string, which never reaches
  TypeScript.
- A flow that replaces the registration (verification reset, registration cycle) clears the old one before it
  creates the new one. If the new registration fails, the account has no registration and `ensureRegistered`
  registers it again, instead of holding a client ID the server has deleted. The clear also removes the copy
  of the client ID that an Android authorization request carried over from v3 can hold, because unlock fills
  a missing client ID in from it.
- The access and refresh tokens go with the registration they were issued to. `clearRegistration` in
  `useTokens` deletes them first, because iOS stores every token under the client ID. Account removal clears
  through the services, so it keeps that order itself.
- The storage did not move. The client ID and issuer are on the native account record and the token is in the
  keychain (iOS) or the encrypted tokens file (Android), so an upgrade reads what the previous release wrote.
- Unlock still fills in a missing client ID from the token and, on Android, repairs a client ID the server
  rejects (#4874). Both write through the owner. They also finish a save that was cut short: Android writes
  two files, so an app killed between them leaves the new token with the old client ID.
- An iPhone restored from a backup gets the account file back but not the keychain, so its account names a
  registration whose signing key and token are gone. Nothing can be signed and no new key can be registered.
  `useRegistrationLost` checks for this once per launch, and the root then shows the reset screen. Only a confirmed
  miss counts: a keychain that cannot be read is not a loss. Android needs no check, because its account file is
  encrypted with a keystore key and cannot outlive the keys.

**Why:** six callers saved the client ID on the account, separately from its token. When the two stopped
matching, the server rejected the device with error 2210 on every launch and it could not recover (#4868).

## Removing an account: a usable account is confirmed first

A control that removes an account the user could still use opens `RemoveAccountConfirmationScreen` (the shared
`DestructiveConfirmationScreen`) and never calls `useFactoryReset` itself. The header Back is the cancel.
Settings, the transfer-complete screen, the "Problem with account" error and the PIN lockout screen all go
through it. Register the screen in the stack that offers the control, under that stack's own route name
(`<Stack>RemoveAccountConfirmation`).

A reset the app itself requires skips the confirmation, because the account is already unusable and there is
nothing left to keep: device authentication turned off, a session that cannot be recovered, a registration lost
from the phone, an invalidated device, an expired setup.

**Why:** Remove account is the PIN lockout screen's only button and it removed the account on the first tap,
although the same account would have been usable again as soon as the lock ended.

## Root phase transitions: a declarative switch that slides

`BCSCRootStack` registers exactly one route, the current phase's (`loading | update | onboarding | auth |
recovery | verify | main`), decided by `getRootPhase` (`state/root/root-phase.ts`) from the store and the routing
facts the root's ViewModel holds. `useRootStackViewModel` (`navigators/useRootStackViewModel.ts`) reads it
through `useRootPhase` and owns the startup effects, the once-per-session verification routing and the
transition decided for each change; the navigator holds the route table and the session
providers only, the way a screen holds its JSX. A phase change is a store dispatch; nothing
`navigate`s or `reset`s between phases. React Navigation treats the swapped route as a `replace` and animates
it like one, with the direction decided per change by `getRootTransition` (`navigators/root-transition.ts`)
from the route being left and the one being entered:

- Into `loading`, `auth` or `onboarding` (a lock, a removed account, a factory reset): no animation. The agent
  provider is disabled in the same commit and the store is cleared under the outgoing stack, so it must
  unmount at once rather than linger for a slide.
- Into `update` (the server's minimum build is above this one): no animation, for the same reason. It is read from
  the server status, which refreshes each time the app becomes active, so it can cut off anything, an ongoing
  verification call included (the call screen ends the call as it unmounts). A failed refresh keeps the block; only
  an answer from the server lifts it. Startup does not wait for the first status just to check the minimum: the
  current phase can open first, and a later unsupported result cuts to `update` as soon as it arrives. A failed
  first fetch lets startup carry on, and the minimum is not persisted, so a relaunch offline is not blocked. A user
  resuming verification still waits for the first status to determine whether to resume or show the outage fallback.
  Home and the verify prompt do not wait for the status either, so until it arrives the server counts as available
  and an outage shows late. Entering verification needs IAS, so the buttons that start it wait for the first status
  through `useServerStatusGate`, spinning in place. A minimum raised later cuts in at once rather than waiting for a safe point: it is rare, it almost
  always lands just after the app becomes active, and the server no longer supports the build. Auto-lock keeps running behind the screen while the app is unlocked.
- Into `recovery`: push, or no animation straight from startup. It is due when the session's tokens could not be read
  at unlock, or when the phone lost its registration (see "Device registration"). A lost registration goes ahead of
  the lock, because the PIN is lost with it and a PIN user could never unlock to reach the reset. Startup does not
  wait for that check, so a late answer can replace the lock screen.
- A change hidden by the global loading overlay: no animation. The device-auth callers of
  `handleSuccessfulAuth` release their overlay in the same continuation as the dispatch, and the overlay
  provider applies that release one commit late (see "Waiting screens"), so the change is decided beneath
  the overlay rather than in the commit that lifts it.
- The same phase under a new navigation key (the outage fallback re-registering the verify stack): no animation.
- Into `main` from outside the session (`auth`, `onboarding`, `recovery`) for a verified user: no animation.
  The session starts with the change and its first Home waits for the account to load, so a slide would
  carry in a blank card; the main stack shows the waiting screen at once instead.
- `verify → main`: pop when leaving a started, unfinished verification (back arrow, "Back to home", Skip after
  walking back to the prompt), so Home comes back from beneath; push otherwise (Skip on the fresh prompt,
  Setup Complete).
- Everything else pushes.

Once a route has entered, its options settle on animated (`IDLE_ROOT_TRANSITION`): a popped card exits with
its own options, so a route left at `animationEnabled: false` would later vanish instead of sliding out.
A phase stack claims `BCSCStackContext` when it mounts and never re-claims it, as two stacks are mounted while
the root slides between them and the incoming one mounts last.
The agent, the account and the record of which system checks have run (`BCSCAgentProvider`,
`BCSCAccountProvider`, `SystemCheckSessionProvider`) are mounted above the root's route and enabled for the
`verify` and `main` phases only: a session. A phase change within the session never restarts them, so the
incoming stack has nothing to wait for; entering any other phase ends the session and clears them.

**Why:** the alternative, every stack always registered and each phase-changing dispatch site also issuing a
navigation action, is two sources of truth that can disagree, across unlock, lock, factory reset, the
`continueVerificationProcess` callers, `useLeaveVerification`, the once-per-session resume and the outage
fallback. The declarative switch had the slide available all along; it only needed the animation turned
back on and told which way each change goes.

**Why each phase is its own stack**, and not a `Group` on one navigator or an Expo Router route group: a phase
stack is a lifetime as well as a route table. Its hooks, its loading gate and its choice of first screen start
when the phase is entered and end when it is left, and a `Group` can hold none of them. On one navigator, a route
that two phases share would also stay open across the change between them, because React Navigation keeps every
open route whose name is still registered: a no-internet modal open at a lock would be left with nothing beneath
it. A `Group` is for sharing registrations between stacks, as `renderSystemModals` does. Expo Router brings its
own navigation core, while Bifold's screens import React Navigation 6, and it needs Expo, which the app removed.
Look at it again if Bifold moves off React Navigation 6.

## Safe areas: chrome in view on its first frame reads the hook

A native `SafeAreaView` learns its inset after it mounts: the view reports the inset to the renderer as a
state update, applied at least a frame later, so it lays out without the padding first. That is invisible
for a screen that enters from off-screen and visible for anything in view on its first frame. The strip under
the tab bar was one: when the main stack mounts beneath a pop (`verify → main`), Home is mostly in view at
once, and the tab bar sat in the home-indicator area for a frame or two before jumping up. Chrome in view on
its first frame sizes itself from `useSafeAreaInsets()`, which the root provider has right from the first
render (`initialWindowMetrics`); `SafeAreaView` remains fine for content that slides in from off-screen.
Bifold's `ScreenWrapper` wraps every screen in the same native view, so a stack's first screen shows the
jump on a root slide too; that change belongs in Bifold and is tracked there.

## QR codes: draw them with `ScannableQRCode`

Show a QR code with `ScannableQRCode` (`app/src/bcsc-theme/components/ScannableQRCode.tsx`), not Bifold's
`QRRenderer` or `react-native-qrcode-svg` directly. It draws black modules on a white card with a quiet zone, and
keeps them that way under the phone's colour inversion settings:

- iOS Smart Invert skips a view marked `accessibilityIgnoresInvertColors`, so the card is marked. It also sets
  `collapsable={false}`: the renderer flattens a view whose only special prop is that flag out of the native tree,
  and the flag goes with it.
- Android colour inversion applies to the whole display and no view can opt out, so while it is on the card is drawn
  inverted (white on black) and the display turns it back. React Native re-reads the setting each time the app comes
  to the foreground, so a change made from Quick Settings while the app stays open shows once the app is reopened.
- Don't redraw from `AccessibilityInfo.isInvertColorsEnabled()` on iOS. Apple documents it as Classic Invert, but it
  has been reported to follow Smart Invert, where the card already opts out, so a redrawn code would show inverted.
- iOS Classic Invert inverts the whole display, with no opt-out and no reliable way to detect it; a QR code shown under
  it stays inverted.

**Why:** with colour inversion on, the Add device QR code showed light on dark and the other phone could not scan it
(#4768).

## Login pushes: take the request from wherever the OS left it

A login request from a saved device reaches the login screen however the user opens the app, not only when they tap
its notification:

- The FCM background handler is registered at module scope (`createFcm`, called from `App.tsx`), not from a React
  effect. A push to an Android app that isn't running starts its JS without mounting `<App>`, and the handler
  captures the request there for when the app opens.
- On iOS, each time the app comes to the foreground it takes the login requests still in Notification Centre and
  removes them, so a later tap can't reopen a used request. iOS runs no app code for a push to a force-quit app, and
  may not wake a backgrounded one. Android can't do the same, as the notification it shows doesn't carry the push's
  data; it already clears all notifications when the app opens.
- Every route goes through the same background capture: held in memory, only the newest kept, dropped once expired,
  and handed to `PairingService`, which opens the login screen after unlock. A request already handed off isn't
  handed off again until it expires, whichever route brings it back: Notification Centre can still show one that a
  tap or an earlier read has handled.

**Why:** a user who started a login from a saved device and opened the app from its icon, rather than the
notification, landed on Home with no login screen.

## Comments: "why, not what"; a doc comment is TSDoc

Default to no comment. A comment explains why, an assumption, or an invariant, in 1–3 lines, never what the next
line does. No section banners and no commented-out code.

A doc comment goes on an exported function, hook or type, and only when it says something the signature can't:
a side effect, a thrown error, a unit, an accepted range, what `null` means, or, for an async function, when the
promise resolves or rejects. Internal helpers get none. Existing doc comments stay until the code they describe
changes.

A doc comment is TSDoc: a summary, then `@param name - description` and `@returns description`. Leave types out
of the tags; the signature already has them. Leave out a tag that would only repeat the parameter name or its
type (`@param props`, `@returns void`), and a summary that only restates the name. Tag lines don't count toward
the 1–3 lines. `eslint-plugin-tsdoc` (`tsdoc/syntax`) checks the syntax: code samples go in fenced blocks under
`@example`, and a literal `{`, `}` or `>` goes in backticks.

**Why:** the tags describe what the types can't (units, accepted ranges, what `null` means), and one shape
for every doc comment is easier to read and review than a mix of TSDoc and bare summaries.

## Render-time throws: wait or step back, never the error screen

A throw while a component renders takes the whole app to the error boundary's "Problem" card: the store and
navigation unmount with it, and the user loses their place. A screen does not throw for something it can
wait out or walk away from.

- **No agent yet, or no longer.** A screen that calls a Bifold hook that needs the agent as it renders
  (`useAgent`, `useConnectionByOutOfBandId`), or renders a Bifold screen that does (`Connection`), is
  registered through `withAgentReadyGate` (`features/agent/AgentReadyGate.tsx`), built once at module scope.
  The gate shows a spinner until the agent is ready, and a retry when it failed to start. Guarding the ways
  in is not enough: the agent can be torn down under a mounted screen (a factory reset, a restart that fails).
- **Opened without its input.** A screen left without something it cannot render without (a route param, a
  value in the store) calls `useStepBackWithoutInput` (`hooks/useStepBackWithoutInput.ts`) and renders
  nothing. The hook logs the problem once and steps back once the screen is the one in view, to wherever the
  screen's own back goes. Log which input is missing, never its value. When hooks follow the check, it lives
  in an outer component that mounts the real screen only with its input (`TakeVideoScreen`,
  `VideoReviewScreen`): returning early between hooks is its own crash the next time the input changes.

A hook that cannot work without its context still throws (`useBCSCApiClient`, the missing-provider checks).
Its callers have nothing to render without it, and the root keeps them from rendering at all: it drops the
outgoing stack in the render that changes the phase (see "Root phase transitions"; pinned by
`RootStack.phase-cut.test.tsx`).

**Why:** the "Problem" card is for bugs nobody planned for. Each of these has a plain way out, and the card
hid it behind a remount of the whole app.
