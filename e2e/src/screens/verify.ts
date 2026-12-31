import { TestIds } from '../test-ids/registry.js'
import { bcsc, defineScreen } from './core/index.js'

/**
 * Verify stack screen objects — the entry spine. VerifyPrompt itself lives in
 * `./onboarding.ts`: it is the onboarding → verify seam and exists only in that session.
 *
 * Card type is serial-derived on main — the backend `authorizeDevice(serial, dob)` call at the
 * EnterBirthdate submit decides the path; there are no card-type buttons. Later verify work extends
 * this module (method/evidence/email screens); if it grows unwieldy, split into a `verify/` folder
 * and keep a barrel at this path.
 */

const v = TestIds.verify
const { common } = TestIds

/**
 * Add-or-transfer choice (`AccountSetup`) — first screen after VerifyPrompt `Continue`, and where the
 * Home card lands a deferred verifier who never chose. `primary` (AddAccount, "Verify my identity") →
 * IdentitySelection · `secondary` (TransferAccount) → transfer instructions.
 * `back` depends on the entry: a first-time verifier returns to VerifyPrompt, a deferred one leaves for Home.
 */
export const AccountSetupScreen = defineScreen({
  self: bcsc(v.accountSetup.addAccount),
  primary: bcsc(v.accountSetup.addAccount),
  secondary: bcsc(v.accountSetup.transferAccount),
  back: bcsc(common.back),
  help: bcsc(common.help),
})

/**
 * `IdentitySelection`. `primary` (Scan) → ScanSerial · `secondary` (OtherID) →
 * DualIdentificationRequired (sets the non-BCSC card process).
 */
export const IdentitySelectionScreen = defineScreen({
  self: bcsc(v.identitySelection.scan),
  primary: bcsc(v.identitySelection.scan),
  secondary: bcsc(v.identitySelection.otherId),
  back: bcsc(common.back),
  help: bcsc(common.help),
})

/**
 * Camera scan screen (`ScanSerial`). Mount auto-requests camera permission and the screen swaps its
 * whole tree around that request — loading view while it is pending, PermissionDisabled when denied,
 * camera when granted — so reach it with `reachCameraScreen`, which accepts the OS dialog whenever it
 * lands instead of racing a fixed window against the re-renders.
 *
 * `primary` (EnterManually) is the CI path around the live camera, and it is a deliberately good anchor:
 * the PermissionDisabled fallback renders the SAME testID as its secondary action, so the flow reaches
 * manual entry whether permission was granted or refused — only the loading view lacks it.
 *
 * Which body rendered is therefore NOT knowable from `self`: `openSettings` exists only in the fallback,
 * so it is the permission-refused marker. Asserted, never tapped — it exits to the OS settings app.
 */
export const ScanSerialScreen = defineScreen({
  self: bcsc(v.scanSerial.enterManually),
  primary: bcsc(v.scanSerial.enterManually),
  back: bcsc(common.back),
  elements: {
    openSettings: bcsc(v.scanSerial.openSettings),
  },
})

/**
 * Manual serial form (`ManualSerial`). Continue is always enabled — validation runs on press, rejecting
 * empty ("Required") and anything outside 3–15 alphanumerics; the input caps at 15 chars, so over-long
 * is not typeable. iOS types the pressable wrapper, Android the inner input (`InputWithValidation`);
 * `error` is that component's shared subtext slot, present only while a message is showing.
 */
export const ManualSerialScreen = defineScreen({
  self: { ios: bcsc(v.manualSerial.serialPressable), android: bcsc(v.manualSerial.serialInput) },
  primary: bcsc(v.manualSerial.continue),
  back: bcsc(common.back),
  inputs: {
    serial: { ios: bcsc(v.manualSerial.serialPressable), android: bcsc(v.manualSerial.serialInput) },
  },
  elements: {
    error: bcsc(v.manualSerial.serialSubtext),
  },
})

/**
 * Birthdate form (`EnterBirthdate`) — a number-pad text field that progressive-formats digits into
 * YYYY/MM/DD (feed it `TestUser.dob`, e.g. "19690913"). `primary` (Continue) validates then fires
 * the backend `authorizeDevice(serial, dob)` and resumes the flow per the derived card type.
 */
export const EnterBirthdateScreen = defineScreen({
  self: { ios: bcsc(v.enterBirthdate.birthdatePressable), android: bcsc(v.enterBirthdate.birthdateInput) },
  primary: bcsc(v.enterBirthdate.continue),
  back: bcsc(common.back),
  inputs: {
    birthdate: { ios: bcsc(v.enterBirthdate.birthdatePressable), android: bcsc(v.enterBirthdate.birthdateInput) },
  },
})

/**
 * `CardScanningError` — reached when the serial scanner fails to read a card repeatedly, and when the
 * EnterBirthdate submit gets `card_not_found` (no card matches the serial + birthdate).
 *
 * `primary` (ScanAgain) and `enterManually` both rebuild the stack on ScanSerial — the scanner entry
 * already in the stack, or a fresh one in place of this screen — so back from ManualSerial lands on
 * ScanSerial, never here or on EnterBirthdate. `secondary` (UseAnotherID) is one-way: it sets the
 * non-BCSC card process and opens DualIdentificationRequired above IdentitySelection.
 */
export const CardScanningErrorScreen = defineScreen({
  self: bcsc(v.cardScanningError.scanAgain),
  primary: bcsc(v.cardScanningError.scanAgain),
  secondary: bcsc(v.cardScanningError.useAnotherId),
  back: bcsc(common.back),
  links: {
    enterManually: bcsc(v.cardScanningError.enterManually),
  },
})

/**
 * `VerificationCardError` — the card-status authorize-failure screen. This models the `MismatchedSerial`
 * variant: `self`/`primary` (TryAnother) returns to IdentitySelection. (The `CardExpired` variant shows
 * `GetBCSC`, which opens an external browser.) A `card_not_found` at the EnterBirthdate submit no longer
 * lands here — see {@link CardScanningErrorScreen}.
 */
export const VerificationCardErrorScreen = defineScreen({
  self: bcsc(v.verificationCardError.tryAnother),
  primary: bcsc(v.verificationCardError.tryAnother),
  elements: {
    birthdate: bcsc(v.verificationCardError.birthdate),
  },
})

/**
 * Verification method selection (`'Verify Options'`) — reached after the id/email steps once the
 * device is authorized. Which of the three method buttons render is backend-driven and the title has
 * no testID, so `self` is the always-present HoursOfService heading. `primary` is In-Person (the CI
 * completion path); the header-left is a settings `menu`, not a back button.
 */
export const VerificationMethodSelectionScreen = defineScreen({
  self: bcsc(v.methodSelection.hoursOfService),
  primary: bcsc(v.methodSelection.inPerson),
  menu: bcsc(v.methodSelection.settingsMenu),
  links: {
    inPerson: bcsc(v.methodSelection.inPerson),
    sendVideo: bcsc(v.methodSelection.sendVideo),
    videoCall: bcsc(v.methodSelection.videoCall),
  },
})

/**
 * In-person verification (`'Verify In Person Instruction'`). `self`/`confirmationCode` is the
 * XXXX-XXXX code the approval helper reads off-screen; `primary` (Complete) → VerificationSuccess.
 * `secondary` (ServiceBCLink) opens an external URL (no in-stack nav).
 */
export const VerifyInPersonScreen = defineScreen({
  self: bcsc(v.verifyInPerson.confirmationCode),
  primary: bcsc(v.verifyInPerson.complete),
  secondary: bcsc(v.verifyInPerson.serviceBcLink),
  back: bcsc(common.back),
  elements: {
    confirmationCode: bcsc(v.verifyInPerson.confirmationCode),
  },
})

/**
 * Verification success (`'Setup Complete'`, no header). `primary` (Continue) exits the verify stack
 * to Home as a verified user; there is no back (header hidden, hardware-back disabled).
 */
export const VerificationSuccessScreen = defineScreen({
  self: bcsc(v.verificationSuccess.continue),
  primary: bcsc(v.verificationSuccess.continue),
})

/**
 * `EnterEmail` — appears after the authorize step ONLY when the card's authorize response carried no
 * verified email. `self`/`email` is the input (always present, iOS types the pressable wrapper);
 * `secondary` (SkipEmail) is offered on BCSC card flows only (hidden for non-BCSC). The photo journey
 * skips it; the combined journey fills a temp-inbox address here.
 */
export const EnterEmailScreen = defineScreen({
  self: { ios: bcsc(v.enterEmail.inputPressable), android: bcsc(v.enterEmail.input) },
  primary: bcsc(v.enterEmail.continue),
  secondary: bcsc(v.enterEmail.skip),
  back: bcsc(common.back),
  inputs: {
    email: { ios: bcsc(v.enterEmail.inputPressable), android: bcsc(v.enterEmail.input) },
  },
  elements: {
    // Presence marker for the conditional email step (see `reachVerificationMethod`): SkipEmail is the
    // stable, always-rendered control on this screen in the skippable BCSC flow — the input can lag.
    // Same testID as `secondary`; declared here so the flow can probe it via the descriptor.
    skip: bcsc(v.enterEmail.skip),
  },
})

/**
 * Selfie-photo instructions (`'Selfie Photo Tips'`) — the first screen of BOTH the send-video and the
 * live-call (open-hours) branches. `primary` (TakePhoto) enters the camera, which is out of CI, so
 * journeys browse in and `back` out.
 */
export const PhotoInstructionsScreen = defineScreen({
  self: bcsc(v.photoInstructions.takePhoto),
  primary: bcsc(v.photoInstructions.takePhoto),
  back: bcsc(common.back),
})

/**
 * Selfie camera (`TakePhoto`) — the front-facing MaskedCamera the send-video and live-call branches
 * both enter from PhotoInstructions. Reach it with `reachCameraScreen`, like every camera screen.
 *
 * `self` is the CANCEL button, not the shutter: PhotoInstructions' own CTA carries the same
 * `TakePhoto` id, so anchoring on the shutter cannot tell "the camera opened" from "we are still on
 * the instructions". For the same reason the instructions CTA must never be tapped with
 * `tapToNavigate` — the id survives the push, so the confirm-and-retry would fire the shutter.
 */
export const SelfieCaptureScreen = defineScreen({
  self: bcsc(v.selfieCapture.cancel),
  primary: bcsc(v.selfieCapture.takePhoto),
  secondary: bcsc(v.selfieCapture.cancel),
})

/**
 * `VideoInstructions` ('Selfie Video Tips') — lists the prompts about to be asked on camera.
 *
 * Every arrival issues a fresh prompt set and `primary` (StartRecording) is disabled until it lands,
 * so enter through `tapWhenEnabled`. `retryLoadPrompts` marks a failed fetch rather than a slow one
 * (`promptsLoading`).
 *
 * `scroll`: StartRecording sits at the BOTTOM of the scroll content, under the server-issued prompt
 * list — over two viewports down on an iPhone SE — and the screen snaps to the top on every focus,
 * so the target is only ever below the fold.
 */
export const VideoInstructionsScreen = defineScreen({
  self: bcsc(v.videoInstructions.startRecording),
  primary: bcsc(v.videoInstructions.startRecording),
  back: bcsc(common.back),
  elements: {
    promptsLoading: bcsc(v.videoInstructions.promptsLoading),
    retryLoadPrompts: bcsc(v.videoInstructions.retryLoadPrompts),
  },
  scroll: { directions: 'down', maxScrolls: 12 },
})

/**
 * `TakeVideo` — the prompted recording. There is no start button: recording arms itself on focus
 * after a 3-2-1 countdown, and the screen wants camera AND microphone permission, so reach it with
 * `reachCameraScreen`.
 *
 * `primary` (NextPrompt) is disabled for the first 2 seconds of each prompt; its last press stops the
 * recording. `secondary` (CancelRecording) abandons the recording.
 */
export const TakeVideoScreen = defineScreen({
  self: bcsc(v.takeVideo.nextPrompt),
  primary: bcsc(v.takeVideo.nextPrompt),
  secondary: bcsc(v.takeVideo.cancel),
})

/**
 * `VideoReview` — accept or retake the recording. `primary` (UseVideo) RESETS the stack to
 * EvidenceUploading; `secondary` (RetakeVideo) returns to the camera with a fresh prompt set. Both are
 * disabled while that refresh is in flight, so tap them enabled-aware.
 */
export const VideoReviewScreen = defineScreen({
  self: bcsc(v.videoReview.useVideo),
  primary: bcsc(v.videoReview.useVideo),
  secondary: bcsc(v.videoReview.retakeVideo),
  back: bcsc(common.back),
  links: {
    togglePlayPause: bcsc(v.videoReview.togglePlayPause),
  },
})

/**
 * `VideoTooLong` — where a recording over 30s lands instead of VideoReview.
 *
 * `primary` (retake) refreshes the prompt set and returns to the camera; `secondary` (cancel) resets
 * to method selection. Both keys are screen-prefixed, so neither collides with VideoReview's pair or
 * the recorder's own cancel.
 */
export const VideoTooLongScreen = defineScreen({
  self: bcsc(v.videoTooLong.cancel),
  primary: bcsc(v.videoTooLong.retake),
  secondary: bcsc(v.videoTooLong.cancel),
})

/**
 * `EvidenceUploading` — uploads the selfie and video on mount, with no confirm step. `primary`
 * (CancelUpload) aborts; the happy path just waits for SuccessfullySent.
 */
export const EvidenceUploadingScreen = defineScreen({
  self: bcsc(v.evidenceUploading.screen),
  primary: bcsc(v.evidenceUploading.cancelUpload),
})

/**
 * `SuccessfullySent` — the post-upload confirmation. `primary` (GoToHome) is the ONLY way out (hardware
 * back is disabled); where it goes depends on the verifier: a first-time verifier is kept in the flow
 * ("Check status" → PendingReview), a deferred one goes Home ("Go to home"). Older builds always go Home.
 */
export const SuccessfullySentScreen = defineScreen({
  self: bcsc(v.successfullySent.goToHome),
  primary: bcsc(v.successfullySent.goToHome),
})

/**
 * `PendingReview` — where a submitted request waits for its agent decision. The screen carries NO
 * manual check of its own (#4968): it re-checks the status on focus, on return to the foreground and
 * when the review push lands, and navigates on to VerificationSuccess or CancelledReview once a
 * decision has landed. A fresh status therefore means re-entering the screen, which is what
 * `waitForSendVideoDecision` polls with.
 *
 * `back` is offered to every verifier (`expectPendingReviewOffersExit`): it does not pop but marks the
 * account unverified, which swaps the whole stack back to Home, where the pending card re-enters.
 * `secondary` (ChooseAnotherWayToVerify) cancels the request behind a confirmation alert — the in-flow
 * way off this screen, and the screen's only button, so it is deliberately not `primary`: nothing
 * should reach for it as a screen's default action.
 */
export const PendingReviewScreen = defineScreen({
  self: bcsc(v.pendingReview.chooseAnotherWay),
  secondary: bcsc(v.pendingReview.chooseAnotherWay),
  back: bcsc(common.back),
  elements: {
    backArrow: bcsc(common.back),
  },
})

/**
 * `CancelledReview` — the rejected-request screen, reached from PendingReview's status check or (via
 * the Home card) as its MainStack twin (the same component on both stacks). It renders its own two
 * buttons, NOT the shared SystemModal, so `self` anchors on the first of them.
 *
 * The agent's reason is body copy with no testID — assert it with `expectCancelledReviewReason`.
 * `primary` ('Verify a different way') returns to verification method selection, keeping the ID,
 * address and email steps; `secondary` ('Restart from beginning') resets the device registration and
 * re-enters verification from the top.
 */
export const CancelledReviewScreen = defineScreen({
  self: bcsc(v.cancelledReview.retryWithNewVideo),
  primary: bcsc(v.cancelledReview.retryWithNewVideo),
  secondary: bcsc(v.cancelledReview.restartVerification),
})

/**
 * Live-call busy/closed (`'Video Verify Closed'`) — the live-call branch when no agent queue is free
 * or it is outside service hours. `self` is the status title; `primary` (SendVideo) resets to method
 * selection, and `back` returns there too.
 */
export const CallBusyOrClosedScreen = defineScreen({
  self: bcsc(v.callBusyOrClosed.callStatusTitle),
  primary: bcsc(v.callBusyOrClosed.sendVideo),
  back: bcsc(common.back),
  elements: {
    callStatusTitle: bcsc(v.callBusyOrClosed.callStatusTitle),
    hoursOfServiceTitle: bcsc(v.callBusyOrClosed.hoursOfServiceTitle),
    reminderTitle: bcsc(v.callBusyOrClosed.reminderTitle),
  },
})

/**
 * `StartCall` — the live-call primer reached after the selfie (open hours only). `primary` (Start call)
 * requests microphone permission and pushes LiveCall, so drive it through `startLiveCall`, which
 * accepts the permission dialogs on the way. The post-selfie stack is [PhotoInstructions, StartCall],
 * so `back` returns to the instructions.
 */
export const StartCallScreen = defineScreen({
  self: bcsc(v.startCall.start),
  primary: bcsc(v.startCall.start),
  back: bcsc(common.back),
  elements: {
    hoursOfServiceTitle: bcsc(v.startCall.hoursOfServiceTitle),
  },
})

/**
 * LiveCall's pre-connect face (`CallLoadingView`) — up through the evidence upload, session mint,
 * WebRTC connect, and the wait for an agent. The screen marker is visible before the delayed Cancel
 * control. The setup stage is copy-only, so queue arrival is matched by text (see `startLiveCall`).
 */
export const LiveCallLoadingScreen = defineScreen({
  self: bcsc(v.liveCall.loadingScreen),
  primary: bcsc(v.liveCall.cancel),
  elements: {
    cancel: bcsc(v.liveCall.cancel),
  },
})

/**
 * LiveCall's connected face — rendered only once an agent (the Pexip chair host) joins. `self`/
 * `primary` is EndCall; `mute`/`video` toggle the local tracks; `havingTrouble` raises a confirm alert.
 */
export const LiveCallScreen = defineScreen({
  self: bcsc(v.liveCall.endCall),
  primary: bcsc(v.liveCall.endCall),
  links: {
    mute: bcsc(v.liveCall.mute),
    video: bcsc(v.liveCall.video),
    havingTrouble: bcsc(v.liveCall.havingTrouble),
  },
})

/**
 * LiveCall's failed face (`CallErrorView`). `self`/`secondary` (GoBack, pops to StartCall) is the
 * marker — its TryAgain renders only for retryable errors, and the id also belongs to
 * VerifyNotComplete. Probed by `startLiveCall` so a failed setup reports the app's error, not a timeout.
 */
export const LiveCallErrorScreen = defineScreen({
  self: bcsc(v.liveCall.errorGoBack),
  primary: bcsc(v.liveCall.errorTryAgain),
  secondary: bcsc(v.liveCall.errorGoBack),
})

/**
 * `VerifyNotComplete` — where an ended call that did not verify lands (the LiveCall exit resets the
 * stack to [VerificationMethodSelection, this]). `self` is the having-trouble link, the only id UNIQUE
 * to this screen; it opens the external help centre, so it is asserted but never tapped. `primary`
 * (SendVideo) and `secondary` (TryAgain) BOTH reset to method selection — confirm-and-retry only
 * TryAgain: the SendVideo id is also method selection's own send-video button, so a retry after the
 * reset would enter the send-video flow.
 */
export const VerifyNotCompleteScreen = defineScreen({
  self: bcsc(v.verifyNotComplete.trouble),
  primary: bcsc(v.verifyNotComplete.sendVideo),
  secondary: bcsc(v.verifyNotComplete.tryAgain),
  elements: {
    sendVideo: bcsc(v.verifyNotComplete.sendVideo),
    tryAgain: bcsc(v.verifyNotComplete.tryAgain),
  },
})

/**
 * Email confirmation (`'Email Verification'`) — enter the 6-digit code emailed to the address from
 * EnterEmail. `self`/`code` is the OTP field; `primary` (Continue) validates the code and RESETS the
 * stack to EmailVerified (a wrong code keeps the screen with an inline error).
 */
export const EmailConfirmationScreen = defineScreen({
  self: bcsc(v.emailConfirmation.codeInput),
  primary: bcsc(v.emailConfirmation.continue),
  back: bcsc(common.back),
  inputs: {
    code: bcsc(v.emailConfirmation.codeInput),
  },
  links: {
    // Swapped for `codeResent` after a resend, and for the rate-limit message while the server limits email.
    resendCode: bcsc(v.emailConfirmation.resendCode),
  },
  elements: {
    // Rendered only while there is an error; its text separates "does not match" (the 404) from a check or
    // a resend that failed.
    codeError: bcsc(v.emailConfirmation.codeError),
    codeResent: bcsc(v.emailConfirmation.codeResent), // "New code sent…", until a submitted code is rejected
  },
})

/**
 * Email verified (`'Email Verified'`, no header) — the success interstitial after a correct code. Its
 * ONLY testID is the shared `Continue`, so callers confirm arrival by the title copy ("Your email has
 * been verified") before tapping `primary`, which RESETS to VerificationMethodSelection.
 */
export const EmailVerifiedScreen = defineScreen({
  self: bcsc(v.emailVerified.continue),
  primary: bcsc(v.emailVerified.continue),
})

/**
 * `AdditionalIdentificationRequired` ('Photo ID Required') — a non-photo BCSC card must add one extra
 * photo ID. Its only testID is the label-derived `Continue` CTA (so `self` defaults to `primary`);
 * confirm the screen by heading copy when arrival matters.
 */
export const AdditionalIdentificationRequiredScreen = defineScreen({
  primary: bcsc(v.additionalIdRequired.continue),
})

/**
 * `IDPhotoInformation` — the primer shown before the document camera; `primary` proceeds to
 * EvidenceCapture.
 */
export const IDPhotoInformationScreen = defineScreen({
  self: bcsc(v.idPhotoInformation.takePhoto),
  primary: bcsc(v.idPhotoInformation.takePhoto),
})

/**
 * `EvidenceCapture` — the MaskedCamera document capture (camera-only; on Sauce the image is injected,
 * else the physical camera is used). `self`/`primary` is the shutter, `secondary` the cancel/close.
 *
 * `maskedCamera` is the container, and it renders EARLIER than the shutter: the container appears once
 * the permission request settles, while the shutter waits on `useCameraDevice` resolving a device (until
 * then MaskedCamera shows a "no camera available" placeholder with no shutter). Probe the container to
 * tell "the push landed" apart from "the camera is still coming up" — anchoring only on the shutter
 * makes a slow camera and a swallowed tap produce the identical failure.
 */
export const EvidenceCaptureScreen = defineScreen({
  self: bcsc(v.evidenceCapture.takePhoto),
  primary: bcsc(v.evidenceCapture.takePhoto),
  secondary: bcsc(v.evidenceCapture.cancel),
  elements: {
    maskedCamera: bcsc(v.evidenceCapture.maskedCamera),
  },
})

/**
 * `PhotoReview` — accept or retake the captured document photo. `primary` (UsePhoto) proceeds to the
 * next side or the typed form; `secondary` (RetakePhoto) re-opens the camera.
 */
export const PhotoReviewScreen = defineScreen({
  self: bcsc(v.photoReview.usePhoto),
  primary: bcsc(v.photoReview.usePhoto),
  secondary: bcsc(v.photoReview.retake),
})

/**
 * `EvidenceIDCollection` — the TYPED document form after capture. `self`/`documentNumber` is the number
 * field (iOS types the pressable wrapper); `primary` (Continue) saves and resumes the flow. The
 * name/birthdate inputs render only for the first of two non-BCSC documents.
 */
export const EvidenceIDCollectionScreen = defineScreen({
  self: {
    ios: bcsc(v.evidenceIdCollection.documentNumberPressable),
    android: bcsc(v.evidenceIdCollection.documentNumberInput),
  },
  primary: bcsc(v.evidenceIdCollection.continue),
  back: bcsc(common.back),
  inputs: {
    documentNumber: {
      ios: bcsc(v.evidenceIdCollection.documentNumberPressable),
      android: bcsc(v.evidenceIdCollection.documentNumberInput),
    },
    lastName: bcsc(v.evidenceIdCollection.lastName),
    firstName: bcsc(v.evidenceIdCollection.firstName),
    middleNames: bcsc(v.evidenceIdCollection.middleNames),
    birthdate: bcsc(v.evidenceIdCollection.birthdate),
  },
  elements: {
    // ALWAYS present: the static hint and the validation errors share this node, so compare its text
    // rather than asserting presence.
    birthdateSubtext: bcsc(v.evidenceIdCollection.birthdateSubtext),
  },
})

/**
 * `EvidenceTypeList` — the document-type picker. Its rows are server-keyed with no container testID, so
 * they go through `selectEvidenceType` rather than this descriptor; the non-photo escape hatch is what
 * IS stable.
 *
 * `otherOptions` renders only on the non-photo BCSC path's first list and REPLACES it with the non-photo
 * list — there is no way back to the photo list, only out to AdditionalIdentificationRequired.
 */
export const EvidenceTypeListScreen = defineScreen({
  self: bcsc(v.evidenceTypeList.otherOptions),
  back: bcsc(common.back),
  links: {
    otherOptions: bcsc(v.evidenceTypeList.otherOptions),
  },
})

/**
 * `DualIdentificationRequired` — the non-BCSC entry ("You must provide two government-issued IDs").
 * Its only CTA testID is the generic `Continue` (shared across screens), so callers confirm arrival by
 * heading before tapping `primary`. `seeAcceptedId` opens the accepted-documents webview.
 */
export const DualIdentificationRequiredScreen = defineScreen({
  primary: bcsc(v.dualIdRequired.continue),
  links: {
    seeAcceptedId: bcsc(v.dualIdRequired.seeAcceptedId),
  },
})

/**
 * `ResidentialAddress` ('Address Entry') — non-BCSC only, after both documents. Text inputs type into
 * the iOS pressable wrapper; `self`/`primary` is the submit button. `province` is a dropdown: tap
 * `province` (link) to open the modal, then `provinceBC`. No country field (hard-coded 'CA').
 */
export const ResidentialAddressScreen = defineScreen({
  self: bcsc(v.residentialAddress.continue),
  primary: bcsc(v.residentialAddress.continue),
  back: bcsc(common.back),
  inputs: {
    streetAddress1: {
      ios: bcsc(v.residentialAddress.streetAddress1Pressable),
      android: bcsc(v.residentialAddress.streetAddress1Input),
    },
    city: { ios: bcsc(v.residentialAddress.cityPressable), android: bcsc(v.residentialAddress.cityInput) },
    postalCode: {
      ios: bcsc(v.residentialAddress.postalCodePressable),
      android: bcsc(v.residentialAddress.postalCodeInput),
    },
  },
  links: {
    province: bcsc(v.residentialAddress.provinceInput),
    provinceBC: bcsc(v.residentialAddress.provinceOptionBC),
  },
})

/**
 * `TransferAccountInstructions` ('Transfer Instructions') — reached from AccountSetup `secondary`
 * (TransferAccount). Its visible title is only the nav-bar heading (a `Screens:` key, not
 * findByText-matchable), so anchor on the always-present `scanQrCode` primary button; return via `back`.
 */
export const TransferAccountInstructionsScreen = defineScreen({
  self: bcsc(v.transferInstructions.scanQrCode),
  back: bcsc(common.back),
})

/**
 * The in-app verify WebView (`VerifyWebView`, the shared `WebViewScreen`) — reached from the header
 * help menu's Learn More or `DualIdentificationRequired` `seeAcceptedId`. It renders no content
 * testIDs; pop it via the pushed screen's header `back` (mirrors `OnboardingWebViewScreen`).
 */
export const VerifyWebViewScreen = defineScreen({
  self: bcsc(common.back),
  back: bcsc(common.back),
})
