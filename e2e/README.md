# _E2E Tests_

_End-to-end tests for BC Wallet and BC Services Card apps using **WebDriverIO (WDIO) + Appium**. The same test suite runs locally (emulator/simulator) and on SauceLabs (real devices), with variant-aware test flows._

## Architecture: per-area journeys + screen-object DSL

The suite is built on a typed **screen-object DSL** and **per-area journey files**. Core conventions:

- **testID keys** live in the app-owned registry `app/src/test-ids/registry.ts`, re-exported here as `src/test-ids/registry.ts` — the exact keys the app passes to `testIdWithKey`. Never write `com.ariesbifold:id/...` literals; wrap registry keys with `bcsc(key)`.
- **Screen descriptors** (`src/screens/<stack>.ts`) map semantic roles (`self`/`primary`/`secondary`/`back`/`help`/`menu` + named `links`/`inputs`/`elements`) to testIDs via `defineScreen`. Journeys call `tap('primary')`, `fill('pin', …)` — never raw selectors. `src/screens/main.ts` is the reference style.
- **Arrange flows** (`src/flows/`) are how journeys earn preconditions — there is no app-side seeding: `completeOnboarding()`, `skipToHome()`, `unlockWithPin()`, `completeVerification()`. The VerifyPrompt is answered **only in the session that completed onboarding**; never relaunch between onboarding and verify entry. The answer decides the exits for the rest of the account's life: `startVerification()` (Continue) makes a **first-time verifier** with no "Back to home" and a back arrow that returns to the prompt, `skipPromptAndStartFromHome()` (Skip, then the Home card) a **deferred verifier** who keeps every exit — pick the entry a journey's later checkpoints need.
- **Journeys** (`test/bcsc/<area>/*.journey.ts`): one file = one app session = one ordered journey of checkpoints, so a failure isolates to its file and reports per scenario. wdio `bail: 0` keeps files independent; `mochaOpts.bail: true` aborts the rest of a file on its first failure. See **[Writing Tests → Journeys](#journeys)** to add one.
- **Test context** (`src/support/context.ts`) carries the active `TestUser` across a journey's checkpoints (`setTestUser` / `getTestUser`). `arrangeTestUser(kind, channel)` (`src/support/identity.ts`) decides who that is: a fixed SIT persona, or a card minted for the session once the route table puts a channel on the IAS test API — see **[Card holders and approvals](#card-holders-and-approvals)**.
- Failure screenshots + JUnit/Allure output land in `e2e/reports/` (gitignored).

## _Prerequisites_

- **_Node.js 20+_** _and_ **_Yarn_**
- _For local runs: [Appium](https://appium.io/) is installed as a devDependency; platform drivers are installed via the setup script_
- _For SauceLabs runs: a SauceLabs account with_ `SAUCE_USERNAME` _and_ `SAUCE_ACCESS_KEY`

## _Setup_

```bash
cd e2e
yarn install
yarn setup    # installs Appium drivers (uiautomator2 + xcuitest)
```

_The_ `yarn setup` _step registers the Appium drivers into Appium's driver registry. This is a one-time step (re-run if you upgrade Appium or want to update drivers)._

## _Running Tests_

### _Suites_

_Tests are organized into named suites. Use the_ `--suite` _flag to select which suite to run:_

| _Suite_      | _What it tests_                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `smoke`      | _App launch + initial navigation (fast sanity check)_                                                |
| `onboarding` | _Onboarding journeys — happy path + detours (`onboarding/*.journey.ts`)_                    |
| `auth`       | _Returning-user unlock journey — PIN unlock, wrong-PIN retry, lockout (`auth/*.journey.ts`)_ |
| `verify`     | _Verification journeys — the four card types + entry spine/detours (`verify/*.journey.ts`)_ |
| `send-video` | _The four send-video journeys alone (`verify/send-video-*.journey.ts`): a scripted agent review against the shared SIT queue. Also inside `verify` / `regression`, but CI runs them in their own one-platform-at-a-time lane and drops them from any parallel multi-device run (`E2E_EXCLUDE_SEND_VIDEO=1`) — see **[Send-video review queue](#send-video-review-queue)**_ |
| `main`       | _Main-stack journeys — unverified gating + settings + wallet credential lifecycle (`main/*.journey.ts`)_ |
| `upgradePartial` | _**Upgrade** from a shipped version (`PREV_VERSION`, see **[Upgrade suites](#upgrade-suites-a-shipped-version-to-the-current-build)**) with a **partial** state — nothing submitted: the unverified account (the base PIN/settings check, one spec per lineage), a saved serial, a captured document awaiting its number, partial non-BCSC progress. No IDCheck, no review queue; the platforms run in parallel_ |
| `upgradeSubmitted` | _Upgrade with a request the server holds but has not decided: an unapproved in-person code (every lineage), a pending send-video review (4.1.x; Android **injection-off** lane, queue drained first). One platform at a time_ |
| `upgradeApproved` | _Upgrade with a decision that landed while the app was **closed** — the update came before the user reopened it: the in-person approval (every lineage), the send-video approval (4.1.x). One platform at a time_ |
| `upgradeVerified` | _Upgrade with a **verified account**: the Profile row, Account Details, the Services catalogue and a pairing-code login must survive the swap. One platform at a time (the shared persona) until its holders mint_ |
| `scan`       | _Card-barcode scanning — non-BCSC→BCSC reroutes + the serial scanner (`scan/*.journey.ts`). **Android + Sauce only**, and also part of `regression`; the iOS configs `exclude` it_ |
| `a11y`       | _Automated accessibility audits over the core unverified screens (`a11y/*.journey.ts`): iOS runs Apple's XCTest audit engine, Android the page-source/screenshot heuristics — see **[Accessibility audits](#accessibility-audits)**. Also part of `regression`_ |
| `device-auth` | _Device authentication on a **locked** device (`device-auth/*.journey.ts`): onboarding on device auth, the "Confirm it's your device" interstitial, a failed match + retry, and the PIN ↔ device-auth switch in Settings with an unlock on each method. **Sauce RDC only**, on its own capability lane (`setupDeviceLock` + `biometricsInterception`, see **[Device authentication](#device-authentication-sauce-device-lock-lane)**) and never inside `regression` — a locked device changes the state every other journey starts from_ |

```bash
# Run by suite name (per-area journey suites)
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --suite smoke
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --suite verify
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --suite main

# Card-barcode scanning on its own — Sauce Android only (it also runs inside `regression`)
yarn wdio configs/sauce/wdio.android.sauce.rdc.conf.ts --suite scan
```

_Without_ `--suite`_, the default spec is_ `smoke.spec.ts`_. The journeys the ID Check portal decides need IDCheck credentials (see the **IDCheck sign-in** section); the ones the IAS test API decides, or that mint their holder, need its client (see **[Card holders and approvals](#card-holders-and-approvals)**). The `main` suite's wallet journey additionally needs the Traction issuer tenant configured (`ISSUER_TENANT_ID`/`ISSUER_API_KEY` in `.env.e2e`, one-time `yarn issuer:provision` — see `issuer/README.md`). A nightly `regression` suite spans all journeys (see the **CI/CD** section)._

### _Local — iOS Simulator_

```bash
# Place your .app build in e2e/apps/ (see apps/README.md)
yarn test:ios:local

# Run a specific suite
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --suite verify

# Run a single spec directly
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --spec test/bcsc/smoke.spec.ts
```

### _Local — Android Emulator_

_For reliable internet in the emulator (e.g. API calls during tests), start the emulator with explicit DNS before running tests. Use the same AVD name as_ `ANDROID_DEVICE` _(default_ `Pixel_7_API_35`_)._

**Option A — start emulator via script (recommended):**

```bash
# Terminal 1: start emulator with DNS, then leave it running
cd e2e
yarn emulator:android

# Terminal 2: run tests (after emulator has booted)
yarn test:android:local
```

**Option B — start emulator manually:**

```bash
# List AVDs; use one that matches ANDROID_DEVICE (see Environment variables)
emulator -list-avds
emulator -avd Pixel_7_API_35 -dns-server 8.8.8.8,8.8.4.4
# Then in another terminal:
cd e2e && yarn test:android:local
```

**Run tests (with emulator already running):**

```bash
# Place your .apk build in e2e/apps/ (see apps/README.md)
yarn test:android:local

# Run a specific suite
yarn wdio configs/local/wdio.android.local.emu.conf.ts --suite verify
```

### _Local — iOS Real Device_

Real-device runs use a **signed `.ipa`** (device build), not the simulator `.app`. The device config uses `IOS_APP_DEVICE` (default `BCWallet.ipa`) so that `IOS_APP=BCWallet.app` in `.env.e2e` does not load the wrong binary.

1. **Build and place the .ipa** in `e2e/apps/` (see [apps/README.md](apps/README.md) — "iOS Real Device Build").
2. In `.env.e2e` set `IOS_APP_DEVICE=BCWallet.ipa` (or leave unset to use the default), and set `IOS_UDID` and `XCODE_ORG_ID` for your device and team.

```bash
# Place your .ipa in e2e/apps/; set IOS_UDID and XCODE_ORG_ID (e.g. in .env.e2e or inline)
IOS_UDID=<device-udid> XCODE_ORG_ID=<team-id> yarn test:ios:device

# Run a specific suite
IOS_UDID=<device-udid> XCODE_ORG_ID=<team-id> \
  yarn wdio configs/local/wdio.ios.local.device.conf.ts --suite verify
```

_Find your device UDID via Finder (click the device name in the sidebar) or:_

```bash
xcrun xctrace list devices
```

**WebDriverAgent (WDA) on real device**
Appium installs **WebDriverAgentRunner** on the device to drive automation. It must be built and signed with your Apple team. If you see `xcodebuild failed with code 65` or "Unable to launch WebDriverAgent", WDA code signing is not set up:

1. **Device:** Trust the computer (USB prompt), enable **Developer Mode** (iOS 16+: Settings → Privacy & Security), and **trust your developer certificate** (Settings → General → VPN & Device Management → your team → Trust).
2. **WDA signing:** Follow [Appium's real device preparation](https://appium.github.io/appium-xcuitest-driver/latest/preparation/real-device-config/). Easiest is [Basic Automatic Configuration](https://appium.github.io/appium-xcuitest-driver/latest/preparation/prov-profile-basic-auto/) (paid Apple Developer account). If that fails, use one of the manual approaches (e.g. open WDA in Xcode: `appium driver run xcuitest open-wda` from the e2e folder, then sign the WebDriverAgent target with your team).
3. **Logs:** Set `SHOW_XCODE_LOG=true` (in `.env.e2e` or inline) to print full xcodebuild output when WDA fails; check `e2e/logs/` after a run.

### _Local — Android Real Device_

The debug APK loads the JS bundle from Metro. To avoid Metro connection errors on a real device:

1. **Start Metro** in the app directory (in a separate terminal): `cd app && yarn start`
2. **Connect the device via USB** with USB debugging enabled.
3. Run the tests. The device config runs `adb reverse tcp:8081 tcp:8081` in `onPrepare` so the device can reach Metro on your machine.

```bash
# Place your .apk build in e2e/apps/ (see apps/README.md)
ANDROID_UDID=<device-serial> yarn test:android:device

# Run a specific suite
ANDROID_UDID=<device-serial> \
  yarn wdio configs/local/wdio.android.local.device.conf.ts --suite verify
```

_Find your device serial via:_

```bash
adb devices
```

### _SauceLabs — Real Devices_

```bash
# One-time: create both env files
cp e2e/.env.e2e.example e2e/.env.e2e              # general e2e settings (variant, flow, devices)
cp e2e/.env.saucelabs.example e2e/.env.saucelabs  # SauceLabs credentials + app filenames

# Run on both platforms (env files are loaded automatically)
yarn test:sauce

# Or individually
yarn test:android:sauce
yarn test:ios:sauce

# Run a specific suite on SauceLabs
yarn wdio configs/sauce/wdio.ios.sauce.rdc.conf.ts --suite verify
```

### _Upgrade suites (a shipped version to the current build)_

_The upgrade suites prove what survives an app update: they boot a **shipped version**, arrange a state on it, install the current build over it mid-session, and assert the state is still there. The worst thing an update can do to a real user is lose their device credential or a review already in the agent queue — so the suites are **state groups**, one per row of the matrix below, and the **version** is a run parameter (`PREV_VERSION`) rather than a suite: every shipped version in `e2e/upgrade-sources.json` runs through every state its lineage can arrange, once a week (`.github/workflows/e2e-upgrade-weekly.yml`), and the weekly brief renders the result as one block per version._

| Suite | State on the previous build | Paths on 4.1.x | 4.0.3 | v3 |
| --- | --- | --- | --- | --- |
| `upgradePartial` | nothing submitted | unverified account (one spec per lineage, `upgrade-unverified*.spec.ts`), saved serial, captured document awaiting its number, partial non-BCSC progress | unverified, serial, document | unverified |
| `upgradeSubmitted` | a request the server holds but has not decided | in-person code unapproved, send-video pending | in-person | in-person |
| `upgradeApproved` | approved while the app was closed, never finished in-app before the update | in-person, send-video | in-person | in-person |
| `upgradeVerified` | a verified account | verified | verified | verified |

_The matrix lives in `src/upgrade-matrix.ts`: each path names its wrapper spec per lineage, or why a lineage cannot arrange it (v3 has no send-video or non-BCSC selectors, and the current build never reads its typed-serial file or keeps a migrant's un-numbered document; 4.0.3 has no frozen send-video or non-BCSC walk). The suites in `configs/wdio.shared.conf.ts` schedule the booted lineage's specs from that matrix, and the weekly brief (`src/brief/upgrade-map.ts`) renders a missing cell as n/a with the reason — so "not run" always means a run produced no result. `yarn brief:check` keeps both honest._

**_Lineages and drivers._** _Only the **arrange** half is version-specific — after the swap every assertion is today's DSL — so each scenario's checkpoints live once, in `test/bcsc/upgrade/scenarios/*.scenario.ts`, parameterised by a **previous-build driver** (`src/flows/prev-build/`). A wrapper spec is one `describe` per scenario, `defineXUpgrade(prevBuildFromEnv())`, and `prevBuildFromEnv()` picks the driver from `PREV_VERSION`'s lineage:_

| Lineage | Versions | Driver | Notes |
| --- | --- | --- | --- |
| `current` | 4.1.0 and later (4.1.1, 4.1.2, 4.1.3, 4.2.0, 4.2.1) | today's onboarding + verify DSL | a release that renames testIDs or reshapes onboarding fails on the old binary — upgrade signal, not flake |
| `v403` | 4.0.x (the shipped 4.0.3 hotfix) | frozen pre-rework walks (`flows/onboarding-v403.ts`, `flows/verify-v403.ts`) | retire with 4.0.3 |
| `v3` | 3.x (3.15.0; 3.15.1 iOS only) | the native app over `src/v3TestIDs.ts` (`flows/onboarding-v3.ts`) | in-person is its only path; a v3 migrant relaunches straight onto the step, and `resumeVerification` also accepts the verify prompt's Skip + the Home card |

_Adding a **lineage** = implement `PrevBuild` for it, map its paths in `src/upgrade-matrix.ts`, and give it its own unverified base spec if its screens differ. Adding a **version** inside an existing lineage = its release assets plus one line in `e2e/upgrade-sources.json` (see `e2e/apps/README.md`, "Upgrade-source binaries")._

**_Prerequisites:_**

1. _The version's build in Sauce storage as `BCSC-v<version>.apk` / `.ipa` — attached to its GitHub release by **Publish Release E2E Builds** (`RELEASE.md`) and re-uploaded monthly by **Refresh E2E Sauce Builds** from `e2e/upgrade-sources.json`._
2. _The current build under test via the standard vars: `ANDROID_APP_FILENAME` / `IOS_APP_FILENAME`._
3. _`PREV_VERSION` (every upgrade suite); for everything but `upgradePartial`, whatever decides its approvals: the `IDCHECK_*` credentials on an allowlisted runner, or the IAS test-API client (see **[Card holders and approvals](#card-holders-and-approvals)**)._

```bash
# One state group, from one version, on Sauce (the CI path; --suite picks the state group)
PREV_VERSION=4.1.3 ANDROID_APP_FILENAME=BCSC-Dev-<current>.apk yarn test:android:upgrade:sauce --suite upgradeVerified
PREV_VERSION=3.15.0 IOS_APP_FILENAME=BCSC-Dev-<current>.ipa yarn test:ios:upgrade:sauce --suite upgradeSubmitted

# Boot another stored build instead of the manifest's (any older BCSC-Dev-<N>); the lineage still follows PREV_VERSION
PREV_VERSION=4.1.3 PREV_ANDROID_APP=BCSC-Dev-9100.apk ANDROID_APP_FILENAME=BCSC-Dev-9301.apk yarn test:android:upgrade:sauce --suite upgradePartial

# From CI: one (suite, version) pair, against a main build or a release copy (release/* builds have no BCSC-Dev-<n> in Sauce)
gh workflow run e2e.yml -f suite=upgradeVerified -f prev_version=4.1.2 -f app_name=BCSC-v4.2.0
# The whole matrix, or a subset — what the Saturday schedule runs
gh workflow run e2e-upgrade-weekly.yml -f versions=4.1.3,3.15.1 -f suites=upgradeVerified

# iOS locally on a USB device (the ipa built from the version's tag — e2e/apps/README.md)
PREV_VERSION=4.1.3 IOS_APP_DEVICE=BCSC.ipa yarn test:ios:upgrade:device --suite upgradePartial
```

_The upgrade configs start with the shipped build as the initial install. During the test, the shared install helper (`src/helpers/app-install.ts`) installs the current build mid-session — on Sauce via the storage-based `mobile: installApp` script (the plain installApp endpoint only accepts http/https; it passes Sauce resigning on both platforms, validated 2026-08-25), locally via `driver.installApp()`. Both builds share the same bundle/package ID (eg. `ca.bc.gov.id.servicescard.dev`), so the upgrade preserves app data. Android installs only go old → new: versionCode = the build run number, so the version upgraded from must be an **older** run than the current one (Android refuses downgrade installs). The `upgradeApproved` scenarios close the app (`closeRunningApp`) before the scripted approval and install over the closed app (`installCurrentBuildOver`); after the relaunch, `finishApprovedVerification` walks whatever the current build shows first (VerificationSuccess, the in-person or pending-review screen, the verify prompt, the Home card) to verified Home._

_`upgradeSubmitted` / `upgradeApproved` on the 4.1.x lineage include a send-video spec, which reviews the shared blind-FIFO queue: those suites run like the `send-video` lane — one platform at a time, the queue drained first, Android injection-off (the Android upgrade config splits into an injection-on lane and an injection-off send-video lane, routed by spec name). `upgradeVerified` and the in-person paths verify the shared persona until the route table puts counter on the test API (see **[Card holders and approvals](#card-holders-and-approvals)**), so they also run one platform at a time (SIT keeps one active device per card). `resume-capture` and `non-bcsc-partial` need camera injection (Sauce)._

### _Variant Selection_

_All commands respect the_ `VARIANT` _env var. Defaults to_ `bcsc` _if not set. Values starting with_ `bcsc` _normalize to_ `bcsc`_; values starting with_ `bcwallet` _or_ `bc-wallet` _normalize to_ `bc-wallet`_._

```bash
VARIANT=bcwallet yarn test:ios:local
VARIANT=bcsc yarn test:android:sauce
```

## _Environment Variables_

_Two env files split general e2e config (including the IDCheck credentials) from SauceLabs credentials:_

- **`.env.e2e`** _— loaded for every run target (local + sauce). Copy from_ `.env.e2e.example`_. Includes the IAS test-API client and the IDCheck credentials for the approvals still on the portal._
- **`.env.saucelabs`** _— loaded only for sauce runs. Copy from_ `.env.saucelabs.example`_._

### _General (`.env.e2e`)_

| _Variable_         | _Default_           | _Description_                                                                   |
| ------------------ | ------------------- | ------------------------------------------------------------------------------- |
| `VARIANT`          | `bcsc`              | _App variant to test (normalized:_ `bcsc` _or_ `bc-wallet`_)_                   |
| `IOS_DEVICE`       | `iPhone 16`         | _iOS simulator/device name (local)_                                             |
| `IOS_VERSION`      | `18.5`              | _iOS simulator/device version (local)_                                          |
| `IOS_APP`          | `BCWallet.app`      | _iOS app filename in_ `apps/` _(local sim)_                                     |
| `IOS_APP_DEVICE`   | `BCWallet.ipa`      | _iOS app filename in_ `apps/` _(local real device)_                             |
| `IOS_UDID`         | _—_                 | _iOS device UDID (iOS real device only)_                                        |
| `XCODE_ORG_ID`     | _—_                 | _Apple Team ID (iOS real device only)_                                          |
| `XCODE_SIGNING_ID` | `Apple Development` | _WDA signing identity; required for automatic signing with current Xcode_       |
| `SHOW_XCODE_LOG`   | _unset_             | _Set to_ `true` _to print xcodebuild output when WebDriverAgent fails to build_ |
| `ANDROID_DEVICE`   | `Pixel_7_API_35`    | _Android emulator/device name (local)_                                          |
| `ANDROID_VERSION`  | `15.0`              | _Android emulator/device version (local)_                                       |
| `ANDROID_APP`      | `BCWallet.apk`      | _Android app filename in_ `apps/` _(local)_                                     |
| `ANDROID_UDID`     | _—_                 | _Android device serial (Android real device only)_                              |
| `NO_RESET`         | `false`             | _Set to_ `true` _to skip app reinstall between runs (preserves app state)_      |

### _SauceLabs (`.env.saucelabs`)_

| _Variable_                 | _Default_             | _Description_                                                                 |
| -------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| `SAUCE_USERNAME`           | _—_                   | _SauceLabs username_                                                          |
| `SAUCE_ACCESS_KEY`         | _—_                   | _SauceLabs access key_                                                        |
| `SAUCE_REGION`             | `us`                  | _SauceLabs data center region (_`us` _or_ `eu`_)_                             |
| `ANDROID_APP_FILENAME`     | `BCSC-Dev-latest.apk` | _Android app filename in SauceLabs storage_                                   |
| `IOS_APP_FILENAME`         | `BCSC-Dev-latest.ipa` | _iOS app filename in SauceLabs storage_                                       |
| `IOS_DEVICE_NAME`          | `iPhone.*`            | _iOS device name regex for Sauce RDC allocation_                              |
| `IOS_PLATFORM_VERSION`     | _unset_               | _Pin iOS version (e.g._ `18`_). Unset = Sauce picks any available match._     |
| `ANDROID_DEVICE_NAME`      | `Google.*`            | _Android device name regex for Sauce RDC allocation_                          |
| `ANDROID_PLATFORM_VERSION` | _unset_               | _Pin Android version (e.g._ `15`_). Unset = Sauce picks any available match._ |
| `BUILD_NAME`               | `local-<timestamp>`   | _SauceLabs build name_                                                        |
| `TEST_NAME`                | `E2E Tests`           | _SauceLabs test name_                                                         |
| `PREV_VERSION`             | _unset_               | _Upgrade suites (required): the shipped version to upgrade from, listed in `upgrade-sources.json`; the configs boot `BCSC-v<version>.*` and pick the previous-build driver by its lineage_ |
| `PREV_ANDROID_APP`         | _unset_               | _Upgrade suites: boot this stored file (or `apps/` file locally) instead of the manifest's `BCSC-v<PREV_VERSION>.apk`_ |
| `PREV_IOS_APP`             | _unset_               | _Upgrade suites: boot this stored file (or `apps/` file locally) instead of the manifest's `BCSC-v<PREV_VERSION>.ipa`_ |

### _IDCheck sign-in (in_ `.env.e2e`_)_

_Whatever the route table leaves on the portal (see **[Card holders and approvals](#card-holders-and-approvals)**) and the queue drain act in the IDCheck SIT portal, which signs its agents in through BC Gov SSO (Keycloak) and Entra ID ("IDIR - MFA"). The sign-in is a short drive of the Microsoft pages in a headless Chrome (`scripts/idcheck-session.mjs`); everything after it is plain cookie-bound HTTP (`scripts/login.mjs`). One sign-in is cached per process, so a journey's drain → review → drain signs in once. The account is the shared IAS test IDIR (`bcsc-ias-test-account` in 1Password); its sign-in name is the account's gov email. Credentials come from_ `process.env` _— locally from_ `e2e/.env.e2e` _(loaded by_ `configs/wdio.shared.conf.ts`_), in CI from 1Password via_ `.github/workflows/e2e.yml`_:_

| _Variable_             | _Description_                                                                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IDCHECK_USER`         | _The account's Entra sign-in name (its gov email). Needs the IDIM Verification Specialist role._                                                          |
| `IDCHECK_PASSWORD`     | _The account password_                                                                                                                                   |
| `IDCHECK_TOTP_SECRET`  | _Base32 seed of the account's authenticator ("software token") MFA — the same seed 1Password renders the live code from. Required for CI; optional locally_ |
| `IDCHECK_LOGIN_HEADED` | _Set to_ `1` _to watch the sign-in in a visible browser_                                                                                                 |

_The browser is Google Chrome where it is installed (dev Macs, GitHub-hosted runners); otherwise run_ `yarn playwright-core install chromium` _once in_ `e2e/`_. Without a TOTP seed the script waits for you to approve the Microsoft Authenticator push on your phone and logs the number to match, so a personal IDIR works for local runs. Check the credentials with:_

```bash
yarn idcheck:check               # sign in, read the portal home; prints the MFA path (silent/totp/push) and landing title
```

_**Staying off Entra's bot-detection radar.** A shared account that signs in too often from an automation-flagged browser gets risk-blocked (see_ `.notes/mfa-account-protection.md`_). Three always-on defences keep sign-ins rare: the browser reuses a **persistent profile** (`~/.idcheck-e2e/profile`, or_ `IDCHECK_PROFILE_DIR`_) so Entra recognises the device and most sign-ins go silent; "Stay signed in?" is answered Yes for the persistent cookie; and a **circuit breaker** (`scripts/entra-auth-guard.mjs`) latches the run after_ `IDCHECK_MFA_MAX_FAILURES` _(default 3) genuine Entra rejections — never on timeouts or an allowlist 403 (its contract is covered by_ `yarn test:unit`_). Knobs:_

| _Variable_                 | _Description_                                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `IDCHECK_STATE_DIR`        | _Where the profile and the sign-in ledger live (default_ `~/.idcheck-e2e`_; CI uses the runner temp dir)_         |
| `IDCHECK_PROFILE_DIR`      | _Override just the browser-profile dir. **Delete it to force a fresh MFA challenge.**_                            |
| `IDCHECK_MFA_MAX_FAILURES` | _Entra rejections before the run latches (default 3)_                                                             |
| `IDCHECK_AUTH_RESET`       | _Set to_ `1` _to clear a latch once the real cause is fixed_                                                      |

_The same_ `scripts/login.mjs` _can also be invoked as a CLI; it loads_ `.env.e2e` _itself when run standalone. Without these credentials, any journey that completes in-person verification (the verified_ `verify` _/_ `main` _journeys, and every upgrade suite but_ `upgradePartial`_) will fail at the approval step. A failed sign-in leaves a screenshot in_ `reports/screenshots/` _and, on a genuine Entra rejection, names the account-protection state._

### _Send-video review queue_

_The send-video journeys upload real verification requests to the SIT IDcheck agent queues and review them through the same IDCheck session (`reviewSendVideoRequest`). The portal has two queues: the **regular** FIFO (the dashboard's "Other Verify Requests", where a cardholder's upload lands) and **Specialist Review** (where a cardless registration lands, and where an agent's "Transfer Request to Specialist" moves anything else). Neither has a **worklist** — a review claims the_ next _request blindly and then checks it is the expected persona on the expected platform — and both are **shared** with the UAT team. Three things follow:_

- _**Never run send-video journeys on two platforms at once.** The personas are shared, so one platform would review (or drain) the other's live upload. CI keeps them out of the concurrent device matrix and runs them in their own_ `send-video` _lane, one platform at a time; a parallel multi-device_ `verify` _/_ `regression` _run drops them automatically (`E2E_EXCLUDE_SEND_VIDEO=1`, with a notice)._
- _**The queues are drained around every submission.** Each send-video journey drains before it submits (so its own upload is the head the review claims), and its teardown drains again if the upload was never reviewed. The nightly ends with a_ `queue-hygiene` _job (`e2e-send-video-queue.yml`) that drains once more, so a run that died mid-journey leaves nothing for the morning. A drain rejects only the **e2e personas'** requests, with the reason "Automated e2e queue cleanup"._
- _**Anyone else's request is never rejected.** At the head of the regular queue it is **moved to the Specialist Review queue** (the portal's own transfer, with a note saying the e2e cleanup moved it), where a person reviews it and where it no longer stands in front of the journeys' uploads. At the head of the specialist queue there is nowhere left to move it, so the drain releases it and leaves that queue alone — which holds up only the cardless journey (`send-video-non-bcsc`), whose upload would queue behind it: that journey fails at its pre-submit check with the reason, and runs again once a person has reviewed the request. The scripted reviews do the same when a stranger's request turns up ahead of theirs._

_On demand — locally with the IDCheck credentials above (and an allowlisted egress IP, e.g. the VPN), or from the Actions tab as **Drain send-video queue**:_

```bash
yarn queue:drain                 # reject the e2e personas' requests; move anyone else's to the specialist queue (scope e2e)
yarn queue:drain --scope all     # reject EVERYTHING queued — a deliberate manual cleanup, never a default
yarn queue:drain --dry-run       # log in and report which queues hold work; claims nothing
```

_Scope_ `e2e` _is the default everywhere (journeys, nightly, the workflow's inputs);_ `E2E_QUEUE_DRAIN_SCOPE=all` _(or_ `--scope all`_) is the only way to make a run reject requests that are not its own. A moved request keeps everything the tester submitted — the move is the portal's own transfer (reference capture 2026-11-03) — but loses its place in the regular queue, which matters to UAT scenarios meant to be worked from there._

_All of this is the portal's. Once the route table puts `send-video` on the IAS test API (see **[Card holders and approvals](#card-holders-and-approvals)**), a card holder's journey mints its holder, reads its usercode before the upload (`readUsercode`: In person → read the code → back, which persists nothing), and the review is one `SEND_VIDEO` decision keyed by that code. No queue is claimed or drained: the pre-submit drain is skipped, and a teardown declines the journey's own undecided request by usercode. Never rehearse that on SIT before SEND_VIDEO answers there: a minted upload left in SIT's queue is foreign to the drain, which moves it to the specialist queue and holds up the cardless journey._

### IAS E2E Test API (in `.env.e2e`)

IAS's non-production test API (`https://<host>/test/idv/v1`) mints BC Services Card test identities and records the agent's side of a verification, keyed by the usercode the app shows. `src/api/ias-test.ts` is the runner's client for it. IAS issued one OAuth 2.0 client per environment, kept in 1Password (`bcsc-mobile-app-cd`: `ias-test-api-dev` and `ias-test-api-sit`); CI loads the SIT one in `e2e.yml` and uses it for whatever the route table puts on it (see **[Card holders and approvals](#card-holders-and-approvals)**).

| Variable | Description |
| --- | --- |
| `IAS_TEST_API_HOST` | The environment's host: `idsit.gov.bc.ca` (SIT) or `iddev.gov.bc.ca` (DEV). A URL works too; only its origin is used (the item's `hostname`) |
| `IAS_TEST_API_CLIENT_ID` | The environment's client id (the item's `username`, which 1Password shows as "key name") |
| `IAS_TEST_API_CLIENT_SECRET` | The client secret (the item's `credential`) |
| `E2E_APPROVAL_SOURCE` | Unset (what CI runs), the route table decides. `api` puts every channel on the API, `idcheck` puts every channel on the portal with the personas. See **[Card holders and approvals](#card-holders-and-approvals)** |

```bash
yarn test-api:check              # mint a token, check both scopes, probe the decision route with a usercode that does not exist
yarn test-api:spec-check         # compare src/api/ias-test-api.yaml with the spec each host publishes (warns, never fails)
```

The hosts do not always run the same build, and the client names what a host answers instead of failing opaquely (`IasTestApiError.kind`):

| Answer | Kind | Meaning |
| --- | --- | --- |
| `501` | `not-implemented` | The route is served but not built yet: a journey can skip with that reason |
| `403` with a token that holds the route's scope | `route-absent` | The host's build does not have the route |
| `400` with an empty body, on a route keyed by a usercode | `unknown-usercode` | The usercode is unknown, or not in a state the call can act on |
| `400` with a body | `unexpected` | The host rejected the request itself (a field it cannot read) |

`yarn test-api:check` exits non-zero unless the decision route is live. Errors name the route with its usercode or serial masked and never carry the secret, the token or a response body.

## _Config Hierarchy_

```
wdio.shared.conf.ts                         ← base (specs, suites, framework, reporters, hooks)
  ├── local/wdio.shared.local.appium.conf.ts   ← + local Appium service
  │   ├── local/wdio.android.local.emu.conf.ts    ← + Android emulator caps
  │   ├── local/wdio.android.local.device.conf.ts ← + Android real device caps
  │   ├── local/wdio.ios.local.sim.conf.ts         ← + iOS simulator caps
  │   └── local/wdio.ios.local.device.conf.ts      ← + iOS real device caps
  └── sauce/wdio.shared.sauce.conf.ts          ← + SauceLabs service
      ├── sauce/wdio.android.sauce.rdc.conf.ts    ← + Android real device caps
      ├── sauce/wdio.ios.sauce.rdc.conf.ts         ← + iOS real device caps
      ├── sauce/wdio.android.sauce.upgrade.conf.ts   ← + Android upgrade (boots BCSC-v<PREV_VERSION>.apk)
      └── sauce/wdio.ios.sauce.upgrade.conf.ts       ← + iOS upgrade (boots BCSC-v<PREV_VERSION>.ipa)
```

_Each leaf config only contains **capabilities** (device name, platform version, app path). Everything else is inherited. Each platform config reads its own env vars (_`IOS_DEVICE_NAME`_,_ `IOS_PLATFORM_VERSION`_,_ `ANDROID_DEVICE_NAME`_,_ `ANDROID_PLATFORM_VERSION`_) to allow CI to control device targeting without config changes._

## _Writing Tests_

### _Screen Objects & TestIDs_

_Screens are described with the action-based **screen-object DSL** (`defineScreen`). A descriptor maps **semantic roles** (`primary`, `secondary`, `back`, `help`, `menu`) plus named `links` / `inputs` / `elements` to test IDs; specs then drive screens **by role**, so a renamed test ID is a one-line descriptor edit rather than churn across every spec. Descriptors live **one file per stack** under_ `src/screens/<stack>.ts`_, built on the low-level_ `BaseScreen` _engine in_ `src/screens/core/`_._

_A spec speaks in roles — never raw test IDs:_

```typescript
import { Timeouts } from '../../src/constants.js'
import { OnboardingIntroScreen, OnboardingPrivacyPolicyScreen } from '../../src/screens/onboarding.js'

describe('App Launch', () => {
  it('cold-starts on the onboarding intro screen', async () => {
    await OnboardingIntroScreen.expectVisible(Timeouts.APP_LAUNCH)
  })

  it('advances Intro → Privacy Policy', async () => {
    await OnboardingIntroScreen.tap('primary') // 'menu' here would be a compile error — no such role
    await OnboardingPrivacyPolicyScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })
})
```

_A descriptor declares the roles a screen exposes._ `Screen` _methods:_ `expectVisible()`_,_ `tap(role)`_,_ `tapWhenEnabled(role)`_,_ `link(name)`_,_ `scrollToLink(name)`_,_ `fill(name, value)`_,_ `read(name)`_,_ `isVisible(name)`_,_ `back.tap()`_,_ `help.open()`_,_ `el(rawTestId)`_. A_ `const` _type parameter keeps role/name keys literal, so undeclared roles fail at compile time and everything autocompletes:_

```typescript
// src/screens/onboarding.ts
import { TestIds } from '../test-ids/registry.js'
import { bcsc, defineScreen } from './core/index.js'

const ob = TestIds.onboarding

export const OnboardingIntroScreen = defineScreen({
  self: bcsc(ob.intro.continue), // proves the screen mounted (defaults to `primary`)
  primary: bcsc(ob.intro.continue), // → Privacy Policy
  secondary: bcsc(ob.intro.learnMore),
  help: bcsc(TestIds.common.help),
})
```

**_Single source of test IDs._** _Test ID **keys** and the_ `com.ariesbifold:id/` _prefix live in one dependency-free registry the app owns,_ `app/src/test-ids/registry.ts`_, re-exported here as_ `src/test-ids/registry.ts`_;_ `bcsc(key)` _wraps a key into the selector both platforms use. The app passes that same key to bifold's_ `testIdWithKey`_, so a rename is one edit and a key an e2e descriptor still uses cannot be dropped app-side without failing_ `tsc` _in PR CI. Pass a_ `{ ios, android }` _pair instead of a bare key for the rare element whose id differs per platform._

> _**v3 native selectors:** the v3 previous-build driver (`src/flows/onboarding-v3.ts`, `src/flows/prev-build/v3.ts`) drives the **native v3 app** (pre-React-Native) via_ `src/v3TestIDs.ts` _— those aren't bifold_ `com.ariesbifold:id/` _keys, so they can't live in_ `registry.ts`_. Everything else — every journey, every screen descriptor, and both variants' smoke — uses the DSL +_ `registry.ts`_. (The old flat_ `BCSC_TestIDs` / `BCWallet_TestIDs` _registry and the deprecated_ `BaseScreen` _shim have been removed.)_

_Element lookup is cross-platform with no branching:_

| _Platform_ | _Strategy_         | _WDIO Selector_                            |
| ---------- | ------------------ | ------------------------------------------ |
| _iOS_      | _Accessibility ID_ | `~com.ariesbifold:id/Continue`             |
| _Android_  | _Resource ID_      | `android=new UiSelector().resourceId(...)` |

<a id="journeys"></a>

### Journeys

Tests are organized as **journeys**, not composable specs. Each `*.journey.ts` file is **one app session running one ordered sequence of checkpoints** (`it` blocks). Area suites glob them (`--suite verify` → `verify/*.journey.ts`). Runner-level `bail: 0` keeps files independent — a failed journey reports and the rest still run — while `mochaOpts.bail: true` stops the rest of a *single* file after its first failure, because later checkpoints depend on the state earlier ones left behind.

A journey earns its preconditions through the UI via **arrange flows** (`src/flows/`), then chains dependent checkpoints so an expensive setup (a verification is ~5–8 min) is paid once and amortized. The one thing arranged outside the UI is who the journey is: its root `before()` asks `arrangeTestUser` for a card holder (see **[Card holders and approvals](#card-holders-and-approvals)**), sets it once, and every checkpoint reads it via `src/support/context.ts`:

```typescript
// test/bcsc/verify/verified-photo.journey.ts (abridged)
import { Timeouts } from '../../../src/constants.js'
import { completeOnboarding } from '../../../src/flows/onboarding.js'
import {
  chooseAddAccount, completeVerification, enterBirthdate, enterSerialManually, startVerification,
} from '../../../src/flows/verify.js'
import { HomeScreen } from '../../../src/screens/main.js'
import { getTestUser, setTestUser } from '../../../src/support/context.js'
import { arrangeTestUser } from '../../../src/support/identity.js'

describe('Verified journey: photo card', () => {
  before(async () => {
    setTestUser(await arrangeTestUser('photo', 'counter')) // the card holder for every checkpoint below
  })

  it('onboards to the verify prompt', async () => {
    await completeOnboarding()
  })

  it('enters the photo serial and submits the birthdate', async () => {
    await startVerification()
    await chooseAddAccount()
    await enterSerialManually(getTestUser())
    await enterBirthdate(getTestUser())
  })

  it('completes verification in person and lands on verified Home', async () => {
    await completeVerification(getTestUser())
    await HomeScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  })
})
```

### Adding a test

- **A new checkpoint on an existing journey** — add an `it` that drives screen objects **by role**, placed so the preceding checkpoints leave the app in the state it needs. Assert arrival with `expectVisible()` before acting, and leave the app in a clean state for the next checkpoint.
- **A new screen** — add a descriptor to `src/screens/<stack>.ts` and any missing testID keys to the app-owned registry `app/src/test-ids/registry.ts`. The keys must match what the app passes to `testIdWithKey` — **verify against the app source**, don't guess. Anchor `self` on a stable, always-present element. For a screen with **no** usable testID (e.g. an inline `<Link>` iOS flattens into its paragraph), assert arrival by heading copy with `engine.findByText('…')` and return via the header `back` — but note not every stack sets `headerBackTestID` (AuthStack doesn't), so confirm the back button is addressable before relying on it.
- **A new journey** — add a `*.journey.ts` under the matching `test/bcsc/<area>/` directory; the area suite globs it automatically. `setTestUser(await arrangeTestUser(kind))` in a `before` hook, arrange preconditions via `src/flows/`, then chain the checkpoints.
- **A new arrange flow** — if several journeys need the same UI-driven precondition, add it to `src/flows/<area>.ts` (used by ≥1 journey, reused by the rest) rather than duplicating steps.

Run just the file you are iterating on:

```bash
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --spec test/bcsc/verify/verified-photo.journey.ts
```

<a id="card-holders-and-approvals"></a>

### Card holders and approvals

A journey drives one card holder, a `TestUser`: the serial, birthdate, names and document numbers it types, and the photos it captures. Its root `before()` asks for one by kind and names how its request is decided (`setTestUser(await arrangeTestUser('photo', 'counter'))`; no channel when nothing is decided):

| Kind | Card | Verify path | Also carries |
| --- | --- | --- | --- |
| `photo` | standalone photo card | serial + birthdate | |
| `combined` | combined card | serial + birthdate | |
| `nonPhoto` | non-photo card | serial + birthdate + one photo ID | a passport number |
| `na` | no card | two IDs + address + email | a licence number and a passport number |
| `u12` | standalone photo card, holder under 12 | serial + birthdate | |

**Who decides a request.** `src/support/approval-routes.ts` is the route table: for each channel, who plays the agent. Either the IAS test API (`decideVerification` in `src/api/ias-test.ts`, keyed by the code the app shows; no sign-in, no serial, no birthdate) or the ID Check portal (replayed after an Entra sign-in; SIT only, with the `IDCHECK_*` credentials and an allowlisted address). The suite moves channel by channel: a row turns to `api` once IAS serves that decision on SIT. Two channels: `counter` (`approveInPersonRequest`: the in-person journeys, the upgrade scenarios, the old-build drivers) and `send-video` (`reviewSendVideoRequest`). Today both are on the portal: SIT answers every COUNTER decision with a 500 since IAS 4.7.0 (DEV decides them), and SEND_VIDEO still answers 501.

- A holder without a card is always the portal's: the API neither mints card type `NA` (an empty 400) nor decides such a registration (an empty 400 for its code).
- Holders move with the decisions. Once any channel is on the API, a journey the API decides, or one that asks for no decision, gets a card minted for the session. Until then, and for a journey the portal decides, the persona answers: the portal's queue drain knows only the personas.
- `E2E_APPROVAL_SOURCE` overrides the table for a local run: `api` puts every channel on the API, to rehearse one before its row moves; `idcheck` puts everything on the portal with the personas, as the suite ran before the move. CI never sets it.
- The API host has to serve the decision: `yarn test-api:check` says so before a session is spent finding out. `IAS_TEST_API_HOST` has to name the environment the app is on (`DEFAULT_ENVIRONMENT` in `app/.env` for a local build; SIT for the Sauce builds).
- Either way the journey taps Complete itself afterwards: a decision does not move the app. The log line for an approval names the flow and the source, never the code.

**Minted holders.** `arrangeTestUser` mints the card through the IAS test API (`mintIdentity`) and shapes it as a `TestUser`. A retry is a new session and mints again.

- The API echoes only the serial and the birthdate and generates whatever is left out, so the given name, gender and birthdate are always sent, under a surname no other session has (`AUTOTEST` + eight letters). The minor's birthdate is six years before today; left alone the API picks an age of 16 to 80.
- Each identity carries the grouping label `e2e-<workflow run id, or local-<user>>-<platform>`. Nothing deletes them: the API has no such route.
- A holder without a card that no one decides (the scan reroutes) is generated instead: a surname of its own and a licence and a passport number that fit the masks the evidence metadata serves.
- A card minted on SIT comes with a verified email, as the personas' do. One minted on DEV does not: there the app shows the email step after the birthdate, and `reachVerificationMethod` skips it.
- A minted holder's values are registered with the redaction (`src/helpers/redact.ts`) and read `<minted>` in failure text. Each mint logs one `[identity]` line and is counted in the session record, which the brief totals in its Sessions line.

**The personas** are the five hand-minted SIT holders (`TestUsers` in `src/constants.ts`, listed in `assets/USERS.md`). Both platforms and every lane share them, and SIT keeps one active device per card, so two lanes verifying the same persona invalidate each other. Until a channel moves to the API every journey takes them; after that, only the journeys the portal decides, in the upgrade suites too. The scan suite photographs a card back rendered for its holder, minted or persona (see **[Authoring injected images](#authoring-injected-images)**).

**Moving a channel to the API**, once IAS serves its decision on SIT:

1. Rehearse it locally with `E2E_APPROVAL_SOURCE=api`.
2. Flip its row in `src/support/approval-routes.ts`. Its journeys, and from the first flip every journey that asks for no decision, then mint their holders.
3. Rename its checkpoint titles that say they are scripted against the SIT portal, with `src/brief/coverage-map.ts` and the brief fixtures (`yarn brief:check` matches titles verbatim).
4. Once its journeys mint, drop the one-platform pins only a shared persona needed (for counter: `upgradeVerified` in `e2e.yml` and `e2e-upgrade-weekly.yml`).
5. Delete what only that channel used on the portal. With no row left on `idcheck`, the portal goes: `scripts/login.mjs`, `scripts/idcheck-session.mjs`, `scripts/entra-auth-guard.mjs`, the queue drains, the `IDCHECK_*` secrets and the personas.

### Runner-side API clients

`src/api/` holds the HTTP clients the runner drives itself, to arrange, assert or clean up, as opposed to anything the device does:

| File | Talks to |
| --- | --- |
| `http.ts` | The shared core. `apiFetch`: a request budget, a non-2xx as `ApiError`, no response as `ApiTransportError`. `pollUntil`: a named budget, with the last observation in the timeout error |
| `issuer.ts` | The e2e issuer and verifier, a Traction tenant (`issuer/README.md`) |
| `ias-test.ts` | IAS's E2E Test API: test identities and agent decisions (see **IAS E2E Test API**) |

A client goes through `apiFetch` and `pollUntil`, reads its credentials from env, and keeps secrets, tokens and card-holder values out of logs and error text; for the IAS client that includes the usercode or serial in a request path and every response body. The helpers that predate this layer (`helpers/pairing-code.ts`, `helpers/approval.ts` with `scripts/login.mjs`, `helpers/email.ts`) keep their own transport.

<a id="accessibility-audits"></a>

### Accessibility audits

`src/helpers/a11y-audit.ts` audits the screen on display and records what it finds — it never fails the checkpoint that calls it. Call it right after a screen's `expectVisible()`, with no transition or keyboard in flight:

```typescript
import { auditScreen, reportA11ySummary } from '../../../src/helpers/a11y-audit.js'

it('audits Settings', async () => {
  await SettingsScreen.expectVisible(Timeouts.SCREEN_TRANSITION)
  await auditScreen('Settings') // findings → Allure attachment + reports/a11y/<platform>/*.json
})

it('reports the accessibility audit roll-up', async () => {
  await reportA11ySummary() // terminal checkpoint: fails on a finding missing from a11y-baseline.json, or if NO audit could run
})
```

What each platform can see is very different, and the report says which engine produced it:

| Platform | Engine | Checks | Blind spots |
| --- | --- | --- | --- |
| iOS 17+ | Apple's audit engine via `mobile: performAccessibilityAudit` (XCTest) | contrast, hit region, element description, traits, clipped text, dynamic type, parent/child, actions | screen-reader announcements and order |
| Android | page-source + screenshot heuristics (`src/helpers/a11y-android.ts`), over the tree TalkBack sees (views marked not important for accessibility are dropped) | tappable elements with no accessible name, unlabeled text fields, touch targets under 44dp (error under 24dp; a row clipped at a scroll edge is skipped), text contrast under 4.5:1 sampled from the screenshot (regions the pushed screen covers are skipped, not flagged) | roles/traits, focus order, live regions, anything semantic — there is no Appium-native audit engine for Android (Google's ATF is in-process only) |

Findings carry a `severity` (`error` = the engine calls it a defect; `warning` = a heuristic that needs a human look) and a `signature` (rule + element identity) that `a11y-baseline.json` is keyed on. A finding missing from the baseline is NEW: the roll-up checkpoint fails on it when the baseline knows the screen (fail-on-new, either severity), and the nightly brief tags it (see **Nightly brief** under CI/CD). A screen the baseline has never seen is reported, not gated, until the baseline is regenerated; a baseline with no section for the platform (or none at all) fails the roll-up outright, since nothing would gate. Neither engine can assert VoiceOver/TalkBack behaviour — that pass stays manual with the UAT team.

```bash
# The whole lane locally (one cheap unverified session, ~20 screens)
yarn wdio configs/local/wdio.ios.local.sim.conf.ts --suite a11y
yarn wdio configs/local/wdio.android.local.emu.conf.ts --suite a11y

A11Y_AUDIT_TYPES=contrast,hitRegion   # iOS: narrow the audit types (default: all)
A11Y_AUDIT_FAIL_ON_NEW=0               # report findings missing from a11y-baseline.json instead of failing the roll-up (default: fail)
A11Y_AUDIT_STRICT=1                    # fail the roll-up on error-severity findings, known or not
```

### _Camera Image Injection_

_The_ `camera` _helper simulates camera input on Sauce Labs RDC via image injection. The injected image replaces the live camera feed for both still capture and video frame output, so the same call works for photo capture, QR/barcode scanning, and video recording._

_Place test images in_ `e2e/assets/images/` _(see_ [`assets/README.md`](assets/README.md)_). Helpers resolve relative filenames from the_ `assets/` _directory automatically._

_The_ `injectPhoto` _function takes a path and a padding object. Padding (in pixels) repositions the image within the injected camera frame — useful for aligning barcodes with the app's scanning target area:_

```typescript
import { injectPhoto } from '../../src/helpers/camera.js'
import { CARD_SCAN_PADDING } from '../../src/constants.js'

// Inject a driver's licence photo for card barcode scanning (with padding)
await injectPhoto('images/dl_velma.jpg', CARD_SCAN_PADDING)

// Inject a selfie for evidence capture (no padding needed)
await injectPhoto('images/id_shaggy.jpg', { top: 0, right: 0, bottom: 0, left: 0 })
await TakePhoto.tap('TakePhoto')
```

_For local testing, camera injection is not available — use a test-mode flag in the app instead._

### _Scanning from injection — verdict matrix_

_Injection replaces the WHOLE camera pipeline, so injected images can drive the app's LIVE barcode/QR
scanners — with hard per-platform limits. Android decodes in-app (CameraX `ImageAnalysis` → bundled
MLKit), so anything MLKit can read from an injected frame fires for real. iOS decodes in the OS
(`AVCaptureMetadataOutput`) and Sauce synthesizes **QR only**, so no injected image can ever fire a
code-39/PDF-417 scan on iOS — that is structural, not tunable (mitigation: the manual serial-entry
path CI already uses)._

| _Platform_ | _Format (surface)_ | _Verdict_ | _Evidence (Sauce job)_ | _Notes / mitigation_ |
| --- | --- | --- | --- | --- |
| Android | PDF-417 (evidence capture — live scanner behind the shutter) | ✅ WORKS | `8819e61675d340b4afa096d6ed886adf`, `ed55eb7cd49e4cf2a3a6240b1b516323` | _Pixel 7 Pro / Android 14; decoded an injected card back and rerouted the flow — why `COMBO_CARD_BARCODE_MASKS` exists_ |
| Android | Code-39 + PDF-417 (serial-scan screen) — full decode | ⚠️ WORKS BUT RACY | `94241d04…`, `88d9f8d377584709a40183aebfe66245` | _Proven: with a purpose-built card the app reached `VerificationCardError` showing the serial AND the birthdate it had decoded — only reachable after both codes decode, pair and hit the backend. Not yet CI-reliable: the screen reroutes to the non-BCSC flow on ANY value-less barcode detection (see below), which usually wins the race. Blocker is app behaviour, not image quality — CI keeps manual serial entry meanwhile_ |
| Android | Non-BCSC reroute at the serial screen | ✅ WORKS (deterministic) | same jobs | _An unrecognised/undecodable code at `ScanSerial` routes to DualIdentificationRequired within seconds, every run — an edge case previously untestable_ |
| Android | QR (FAB scanner) | ✅ WORKS | `a6f63e6f9f674fab95eea0f560918234` | _junk QR → "not recognized" modal AND pairing QR → full strategy pipeline, both first try; transfer-in scanning shares the same camera component_ |
| iOS | QR (FAB scanner) | ✅ WORKS | `d7ea2c3c39c548a8a7ddc422d2c32714` | _Sauce's synthesized QR metadata reaches the vision-camera delegate: junk QR → "not recognized" modal AND pairing QR → full strategy pipeline_ |
| iOS | Code-39 / PDF-417 (any surface) | ❌ DEAD (structural) | `d7ea2c3c39c548a8a7ddc422d2c32714`, `e7214db3895d4d67bb05d053e38e6350`, `3b6691b413534c2299051991a0dc85e5` (serial: bare code-39, bare PDF-417, card back), `56f3c3775264490c8d92bf98465fd066` (evidence capture) | _Proven, not just documented: the injected card is plainly VISIBLE and sharp in the iOS preview, and code-39/PDF-417 still never fire, while QR fires reliably from the same image. iOS decodes in the OS (`AVCaptureMetadataOutput`) and Sauce only synthesizes QR metadata, so no rotation/clarity/size change can ever help. Mitigation: manual serial entry_ |

_What that buys CI today, split by what each platform can actually do:_

- **_QR, both platforms_** _(in the regular journeys): `unverified-main.journey.ts` injects an
  unrecognised QR and asserts the error modal; `verified-combined.journey.ts` injects a QR
  carrying a freshly minted pairing code and asserts the app logs in and names the service._
- **_Card barcodes, Android only_** _(the `scan` suite): the non-BCSC → BCSC reroutes, one journey per
  card type plus one on the second ID, and the serial scanner's unrecognised-code path. The reroute
  journeys are the end-to-end proof that Android reads a card barcode off an injected frame — decode →
  decoder strategy → `/device/barcodes` → navigation._

_Still NOT automated: the serial-scan HAPPY path (scan your own card and get authorized). It is dead on
iOS and racy on Android — the screen reroutes on any value-less detection before a clean read lands —
so both platforms keep manual serial entry. See the app-behaviour note at the end of this section._

#### _Injecting a scan target_

_Use `injectScanTarget` for an image, committed or rendered (a card back), and `injectQrCode` for a
payload only known at runtime (a live pairing code). Both centre the code on a frame-aspect white
canvas — which doubles as an oversized quiet zone — and both must run **before** the scanner opens:
swapping the image into a live camera leaves transition frames carrying only part of it, which the
scanner reads as a malformed code._

```typescript
import { injectQrCode, injectScanTarget } from '../../src/helpers/camera.js'
import { cardBackOf, renderCardBack } from '../../src/helpers/card-back.js'
import { fetchPairingCode, pairingQrUri } from '../../src/helpers/pairing-code.js'

const session = await fetchPairingCode()
await injectQrCode(pairingQrUri(session.pairingCode)) // rendered at runtime
await injectScanTarget(await renderCardBack(cardBackOf(getTestUser()))) // the holder's card back
```

<a id="authoring-injected-images"></a>

#### _Authoring injected images_

_Two rules, both learned the hard way:_

1. **_Always author 16:9 LANDSCAPE._** _Sauce scales the injected image to FILL the landscape sensor
   frame (1920×1080) and center-crops the overflow. A portrait image loses its top and bottom thirds
   on Android — enough to clip a barcode clean out of the analysed frame — and on iOS it fails to
   inject at all, leaving Sauce's placeholder image on screen. A 16:9 image maps ~1:1._
2. **_Size codes by their fraction of image width, not absolute pixels_** _(the frame rescales
   everything). For PDF-417, column count — not payload length — sets module width: the data region
   is `columns × 17` modules, so fewer columns means fatter, more decodable modules. Never resample a
   barcode with a smoothing kernel: a blurred bar merges, and code-39 has no checksum to catch it, so
   it decodes as a silently WRONG serial._

_`renderCardBack` (`src/helpers/card-back.ts`) builds a combo-card back at run time for the holder a
journey scans, a persona or a card minted for the session: nothing is committed. The PDF-417
carries ICBC's 3-track layout exactly as the app's spec-based parser demands it — track 3 is a fixed
82-character block whose security field zero-pads the serial — because the parser rejects the whole
code when any track is malformed, and then the live scanner never reads the card and the reroute never
fires. The name comes from the holder, the serial is the card's, and the expiry is five years out.
`yarn test:unit` reads both codes back off a rendered frame and checks the tracks against that
parser's grammar (`scripts/card-back.test.mjs`)._

_The cards are generated rather than photographed because the serial screen needs BOTH codes — the
serial from the 1D code-39 and the birthdate from the PDF-417 — matching the same holder. The shared
`dl_*.jpg` template's own 1D codes encode the design default `S00021029`, which would authorize a
nonexistent card._

> **_App behaviour that limits this (worth its own ticket):_** `ScanSerialScreen` reroutes to the
> non-BCSC ("two government-issued IDs") flow the instant any scanned code fails to decode, guarded
> only by "nothing captured yet". Since the vision-camera patch enables ML Kit's
> `enableAllPotentialBarcodes()` and `ScanSerialScreen.onCodeScanned`'s decode loop does not filter
> value-less codes, a partial detection triggers it — so a real user whose card is still half-aligned can be bounced out of the
> BCSC flow before the scanner ever gets a clean read. Seven purpose-built image variants across six
> device sessions (varying geometry, sharpness, module size, orientation and injection ordering) all
> reroute within seconds, so this is not an image problem. Skipping value-less codes in
> that loop — the same guard it already applies to `type === 'unknown'` — would fix the
> user-facing behaviour and make this screen testable by injection._

### Device authentication (Sauce device-lock lane)

_The app offers "use device authentication" only when the OS calls the device secure —_ `KeyguardManager.isDeviceSecure` _on Android,_ `LAContext.canEvaluatePolicy(.deviceOwnerAuthentication)` _on iOS — and public pool devices carry no screen lock, so on a plain session the secure-app step renders the PIN option alone. Two per-session Sauce capabilities change that, and the_ `device-auth` _suite runs on a capability lane that requests both:_

- `setupDeviceLock: true` _— Sauce sets a real screen lock for the session (000000 on Android, 089675 on iOS). The option renders and the OS credential prompt is real; typing the passcode answers it. On iOS that sheet is invisible to the driver, so it would be typed blind._
- `biometricsInterception: true` _— Sauce swaps the biometric APIs for its own, and_ `sauce:biometrics-authenticate=true|false` _answers the app's prompt (`helpers/biometrics.ts`). Measured 2026-09-10: this alone also makes the option render on both platforms — on Android the instrumentation flips the keyguard check, which the docs do not list — but the lane keeps the lock too, so each option covers the other's failure mode._

_A mocked answer drives the same path a real match does: the app binds no key to the sensor, so success means "read the stored hash and rotate the wallet key" either way. What it cannot drive: the same-prompt retry after an intermediate biometric failure (Sauce's_ `=false` _settles the prompt as an error, and the app drops back to the "Confirm it's your device" interstitial), and "App reset for security" (the OS lock removed after enrolment)._

_Both options change the state every other journey starts from, so they are never a global switch: the RDC configs give_ `device-auth/*.journey.ts` _its own lane (`DEVICE_AUTH_SPECS`) and exclude those files from every other lane, the suite is not part of_ `regression`_, and the nightly runs it last in its chain. The App Storage "Device Passcode" setting stays OFF on every app group — Sauce applies it to all uploaded versions of the app, which would lock the device under every journey of every build._

```sh
# the journey, on its lane (Sauce RDC only; it skips itself anywhere else)
yarn test:android:sauce --suite device-auth
yarn test:ios:sauce --suite device-auth
```

## _CI/CD_

_Tests run automatically in GitHub Actions via a device matrix that controls which OS versions are tested:_

| _Trigger_            | _Suite_      | _Device Matrix_                     | _Variant_  | _Biometrics_ |
| -------------------- | ------------ | ----------------------------------- | ---------- | ------------ |
| _PR_                 | `smoke`      | _1 iOS (18) + 1 Android (15)_       | `bcsc-dev` | _No_         |
| _Nightly (schedule)_ | `regression` | _1 iOS (18) + 1 Android (15)_ | `bcsc-dev` | _—_          |
| _Weekly (schedule, Saturday)_ | `upgradePartial` → `upgradeSubmitted` → `upgradeApproved` → `upgradeVerified`, × every version in `upgrade-sources.json` | _1 iOS (18) + 1 Android (15) per version; iOS only where the version shipped iOS only_ | `bcsc-dev` | _—_ |

> _The nightly `regression` suite (all per-area journeys) replaces the retired `happy-path` / `full-regression` suites. It is the default suite in_ `e2e-nightly.yml` _and selectable from_ `e2e.yml` _(alongside the per-area suites); the four upgrade suites (`upgradePartial`, `upgradeSubmitted`, `upgradeApproved`, `upgradeVerified`) are separate because each boots an OLD build via its own config — they run once a week in `e2e-upgrade-weekly.yml` (Saturday 12:00 UTC): one `e2e.yml` call per suite × version in `upgrade-sources.json`, `prev_version` naming the build to boot, iOS-only versions on an iOS-only matrix, the four suites chained with the queue users and the verifying suites one platform at a time, and a brief of their own (`yarn brief --upgrades`: one block per version, every state as a row, the booted build named from the session records) — see **[Upgrade suites](#upgrade-suites-a-shipped-version-to-the-current-build)**. `a11y` rides inside `regression` on both platforms; a NEW finding (one missing from `a11y-baseline.json`) fails the roll-up checkpoint only when the `a11y` suite is dispatched on its own — inside the nightly regression it is advisory, flagged by the brief, so a heuristic that changes its mind with the light (contrast sampled over a camera preview) cannot turn the blocking lane red (`A11Y_AUDIT_FAIL_ON_NEW`, set per suite in `e2e.yml`). `scan` is inside `regression` but Android-only — the iOS configs list it in_ `exclude` _(`ANDROID_ONLY_SPECS`), so those specs are dropped before scheduling instead of costing an iOS session each to reach a skip._

_The four send-video journeys are excluded from that concurrent regression matrix and run right after it as their own_ `send-video` _lane — both platforms, one at a time (`max_parallel: 1`) — because they review a shared, blind-FIFO SIT agent queue with shared personas (see **Send-video review queue**). The journeys drain that queue around their own uploads, and the nightly ends with a_ `queue-hygiene` _job that drains it once more._

_The device matrix is passed as a JSON array of_ `{platform, device, os_version}` _objects to_ `e2e.yml`_. Each entry spawns a separate SauceLabs session with its own logs and pass/fail status._

_The app under test is the main build's Sauce storage copy, `BCSC-Dev-<build_number>.*`. A dispatch of_ `e2e.yml` _or **E2E Nightly** can name any other stored build instead via_ `app_name` _(the storage name without extension, e.g. `BCSC-v4.1.3` — a shipped release, which has no `BCSC-Dev` copy because `release/*` builds never get one); the platform job appends its own `.apk` / `.ipa`._

_E2E Nightly only ever looks up main builds, so a dispatch on any other branch must name its build (`app_name` or `build_number`) or it fails before any Sauce session starts: the specs come from the dispatched branch, and a release branch's specs describe that release, not main's newest build. To run the nightly against a release once its GitHub release is published:_ `gh workflow run e2e-nightly.yml --ref release/<x.y.z> -f app_name=BCSC-v<x.y.z>`_._

_The nightly ends with the_ `device-auth` _lane (both platforms, last in the chain so its two sessions stay inside the cap): the device-authentication journey on a Sauce session whose device carries a screen lock and biometric interception — see **[Device authentication](#device-authentication-sauce-device-lock-lane)**._

_**Note:** There is no E2E job on_ `main` _merge by design — regression is deferred to the nightly workflow so SauceLabs devices stay free during the day when multiple PRs merge. The approvals the route table leaves on the BC Gov ID Check portal need the runner's egress IP allowlisted with it; see the notes in_ `e2e-nightly.yml` _and use the "Verify Allowlist Connectivity" workflow to confirm reachability._

_**Concurrency:** SauceLabs sessions are limited to_ `max-parallel: 2`_. For PRs (2 devices = 2 jobs) this fits within a single round. Nightly uses the same two-device matrix; it runs longer end-to-end because the send-video and device-auth lanes chain serially after the regression. The weekly upgrade run is hours of serial device time on its own, which is why it has its own Saturday slot._

### Nightly flake taxonomy and lane rules

Every red nightly of Oct 7–14 2026 was reviewed down to the checkpoint (`tmp/e2e-nightly-review-2026-10-14.md` in the review branch; the brief's `sig` ids make the same tally repeatable). None of the red lanes was Sauce device flakiness; the causes, and the rules that now keep them out:

| Cause | Rule / guard |
| --- | --- |
| **Shared personas, one device per card.** Both platforms verify the same five SIT personas (`TestUsers`), and SIT keeps one active device per card: whichever lane verifies a persona later invalidates the other's device at its next cold start ("Device invalidated" on the combined journey's cold deep link and the upgrade's post-install unlock). A retry re-verifies the same persona, so retries of verified journeys are not hermetic. | Lanes that verify the same persona on both platforms run them one at a time (`send-video`, and the weekly `upgradeSubmitted` / `upgradeApproved` / `upgradeVerified`: `max_parallel: 1`). The fix is a card per session, which journeys mint once their channel is on the test API (see **[Card holders and approvals](#card-holders-and-approvals)**). |
| **One Entra account, two lanes signing in at once.** The platform jobs run the same specs in step, so their cold IDCheck sign-ins mint the same TOTP code in the same 30 s window; the code page then sat for the whole deadline. | `IDCHECK_TOTP_WINDOW_PARITY` (iOS even windows, Android odd — `e2e.yml`), and `scripts/idcheck-session.mjs` resubmits a code that brings no verdict within 12 s, retypes a password Entra's re-render wiped ("Please enter your password"), and gives the IDCheck landing 30 s. |
| **An app change the journey never adapted to.** #4792 surfaces an injected biometric failure as the error modal; the device-auth journey waited for a prompt under it. | `recoverFromFailedDeviceAuth` closes the modal (logging its error code) and asserts it on Android. Adapt journeys in the PR that changes the UX. |
| **A heuristic that depends on the light.** Android `text-contrast` sampled the live camera frame on ScanSerial. | Camera screens skip it; NEW findings are advisory in the nightly (above). |
| **Old pool devices.** Every device-bound iOS flake (recorder error 2002, undecoded injected QR, controls under the number pad, a hung session) was an iPhone 11/12/SE/Mini unit; the retry on a 13–16 unit passed. | The iOS matrix pattern is `iPhone 1[4-6].*`. Scroll hunts close an open keyboard before the first swipe (a footer button outside the form's scroll view never scrolls out from under one) and keep the band above an iOS number pad, which has no key to close it; the birthdate form closes its via the field label. |
| **Runner → SIT connectivity.** 5–17 connect timeouts a night, usually absorbed by the pairing-code mint retry; on 2026-10-15 all 20 attempts on both lanes — always the mint's second hop, which Node's fetch had put on a fresh connection. | The whole mint rides one keep-alive connection (an `undici` Agent with `connections: 1`), so only its first hop ever connects; five attempts with a growing wait; `verify-allowlist-connectivity.yml` probes both mint hops with TCP/TLS handshake times; the email inbox keeps polling through a placeholder body; issuer-side polls in the wallet journey run under a driver keepalive. |

### Nightly brief

Every nightly run ends with a **brief** — one page on the run's Summary tab (and the `e2e-nightly-brief` artifact: `brief.md` + `brief.json`) rendered from the `e2e-reports-*` artifacts of every lane: the UAT checklist with an iOS and an Android column, every other journey, every failure with its checkpoint, and the accessibility findings against `a11y-baseline.json`. Dispatching **E2E Nightly** with a `suite` renders the same page for that suite (it resolves the build itself unless the dispatch names one), and `yarn brief --reports <dir>` renders it locally from downloaded `e2e-reports-*` artifacts. Nothing in it fails a run — it is what to read instead of downloading artifacts.

| Symbol | Meaning |
| --- | --- |
| ✅ / ❌ | every listed checkpoint passed / at least one failed |
| ⛔ blocked | never ran because an earlier checkpoint in the same file failed (`mochaOpts.bail`) — the reporter writes nothing for those, so the brief counts them from the spec's `it` titles |
| ⏭️ skipped | a runtime `this.skip()` — an env or data gate (Sauce-only, iOS-only, missing SIT data) |
| ⬜ not run | no result for it in these reports (lane not run, spec not scheduled, worker never got a session) |
| ➖ n/a | not applicable on that platform (e.g. card-barcode scanning on iOS) |
| 📝 manual | proved by the UAT team, not automation — the manual script is linked |
| 🔌 session terminated | Sauce killed the session mid-journey, almost always because the app stopped answering the driver (a hung main thread); the checkpoint it died on fails and the rest of the file is blocked |

Every failure links its Sauce job and carries a `sig` — a stable id of platform + file + checkpoint, so the same failure can be counted across a fortnight of briefs — and the **Retried and passed** table lists every journey `specFileRetries` rescued with its first attempt's failure and the devices involved: a flake a retry absorbs still costs five to ten minutes of device time a night, and is only ever noticed here. The **Sessions** table lists every journey's attempts in order (`❌ 1 · ✅ 2`), each linked to its job. Both come from `reports/sessions/*.json`, one record per WebDriver session that the config hooks write as the journey runs (spec, device, Sauce job, every checkpoint's outcome). That record is also what stands in for the JUnit of a session Sauce terminated: the reporter writes its XML only when the worker ends, and the runner's session teardown throws first on a dead session, leaving a 0-byte file — without the record such a journey would read ⬜, as if it had never run. That 0-byte file is itself proof of a terminated session: the worker's last attempt reads 🔌 even when it died in a hook and its record closed as an ordinary failure. The lane line reads from the reports too: when a lane's job passed but a journey in its reports did not, the lane shows `❌ (job ✅)`.

Cells show `passed/listed` plus tallies when not everything listed passed (`✅ 4/5 ⏭1`). The rows come from `src/brief/coverage-map.ts` — each UAT row names the spec files and exact `it` titles that prove it, per platform — and `yarn brief:check` (the brief job runs it first) fails when a listed title no longer exists or a journey under `test/bcsc/` is not mapped, so renaming a checkpoint means updating the map. `smoke.spec.ts` is the PR gate and has no row: the nightly never schedules it.

```bash
yarn brief --reports reports                                   # the brief for a local run, to stdout
gh run download <run-id> -p 'e2e-reports-*' -D artifacts && yarn brief --reports artifacts --out brief.md
yarn brief:check                                               # the coverage map + the fixture self-test
yarn a11y:baseline --reports reports                           # re-snapshot the known a11y findings after triage
```

The accessibility section lists only screens with errors, per platform, with how many findings are NEW versus `a11y-baseline.json` (platform → screen → issue `signature`). A screen the baseline has never seen shows all its findings as NEW and says so. The baseline gates the roll-up checkpoint when the `a11y` suite runs on its own — a NEW finding on a screen it knows fails it — while the nightly regression runs it advisory (`A11Y_AUDIT_FAIL_ON_NEW`, set per suite in `e2e.yml`; `=0` locally to report only). Regenerate it once the findings are triaged, and review its diff like code. Camera screens skip `text-contrast` by design (`auditScreen(name, { skip: ['text-contrast'] })`): the sampler reads the screenshot, and over a live preview it measures the frame.

## _Local App Binaries_

_Place local builds in_ `e2e/apps/` _for local testing. See_ [`apps/README.md`](apps/README.md) _for instructions on producing builds._

## _Design Principles_

1. **_One test suite, many targets_** _— the same specs run locally and on SauceLabs. Config files are the only difference._
2. **_Variant + suite driven_** _— the_ `VARIANT` _env var selects which test directory to run (e.g._ `test/bcsc/`_), while_ `--suite` _selects scope:_ `smoke` _for a quick sanity check, or a per-area journey suite (_`onboarding`_,_ `auth`_,_ `verify`_,_ `main`_) for that area's ordered journeys._
3. **_Action-based screen objects_** _— specs drive screens by semantic role via typed descriptors (_`defineScreen`_, one file per stack under_ `src/screens/`_) on the_ `BaseScreen` _engine in_ `src/screens/core/`_. Test IDs come from one dependency-free registry the app owns (_`app/src/test-ids/registry.ts`_), so a renamed id is a single edit and undeclared roles fail at compile time._
4. **_Workspace package_** _—_ `e2e/` _is a Yarn workspace package with its own_ `package.json`_, isolated from_ `app/`_._

## _Directory Structure_

```
e2e/
├── package.json                             # workspace package with WDIO + Appium deps
├── tsconfig.json                            # TypeScript config (strict, ESNext modules)
├── eslint.config.mjs                        # ESLint flat config
├── .env.e2e.example                         # general e2e config template (copy to .env.e2e)
├── .env.saucelabs.example                   # SauceLabs credentials template (copy to .env.saucelabs)
│
├── a11y-baseline.json                       # known accessibility findings (yarn a11y:baseline); the brief flags NEW ones
├── upgrade-sources.json                    # the shipped versions the upgrade suites start from (the weekly run, the monthly refresh and the configs read it)
│
├── scripts/
│   ├── brief.ts                             # renders the e2e brief from report dirs (yarn brief)
│   ├── brief-check.ts                       # coverage-map validator + fixture self-test (yarn brief:check)
│   ├── a11y-baseline.ts                     # snapshots a11y findings as the baseline (yarn a11y:baseline)
│   ├── fixtures/brief/                      # hand-written reports the self-test asserts against
│   ├── issuer-provision.ts                  # issuer tenant bootstrap / CI preflight (yarn issuer:provision)
│   ├── issuer-smoke.ts                      # issuer API smoke, no device (yarn issuer:smoke)
│   ├── test-api-check.ts                    # IAS test-API preflight: token, scopes, decision route (yarn test-api:check)
│   ├── test-api-spec-check.ts               # committed test-API spec vs the one each host publishes (yarn test-api:spec-check)
│   ├── idcheck-session.mjs                  # IDCheck sign-in (headless Chrome → cookie jar), cached per process
│   ├── login.mjs                            # IDCheck portal driver: in-person approval, send-video review, queue drain
│   ├── setup-drivers.mjs                    # installs Appium drivers (yarn setup)
│   └── start-android-emulator.mjs           # launches emulator with DNS (yarn emulator:android)
│
├── ias-fake/                                # in-memory fake of the IAS API; its own Yarn project (see ias-fake/README.md)
│
├── configs/
│   ├── wdio.shared.conf.ts                  # base WDIO config (framework, reporters, suites, hooks)
│   ├── local/                               # local Appium: emulator/simulator + real-device caps
│   └── sauce/                               # SauceLabs service + rdc / upgrade caps
│
├── src/
│   ├── constants.ts                         # Timeouts, TestUsers, TEST_PIN, and shared values
│   ├── e2eConfig.ts                         # variant detection (bcsc / bc-wallet)
│   ├── upgrade-matrix.ts                    # the upgrade matrix: state × path → wrapper spec per lineage (the suites and the weekly brief read it)
│   ├── v3TestIDs.ts                         # v3 native app selectors (iOS + Android) for the v3 previous-build driver
│   │
│   ├── api/                                 # HTTP clients the runner drives itself (not the device)
│   │   ├── http.ts                          # apiFetch + pollUntil: request budgets and typed errors
│   │   ├── issuer.ts                        # the e2e issuer/verifier (Traction tenant)
│   │   ├── ias-test.ts                      # IAS E2E Test API: test identities, agent decisions
│   │   └── ias-test-api.yaml                # that API's contract, as DEV publishes it
│   │
│   ├── brief/                               # the nightly brief: JUnit → coverage map → markdown
│   │   ├── coverage-map.ts                  # UAT rows + every journey → proving spec files / it titles, per platform
│   │   ├── upgrade-map.ts                   # the upgrade matrix → one section per state and row per path, per shipped version (the weekly brief)
│   │   ├── junit.ts                         # JUnit XML → suite results (bail cascade → blocked, retries deduped)
│   │   ├── evaluate.ts                      # row × platform → pass/fail/blocked/skipped/not-run/n-a/manual
│   │   ├── a11y-summary.ts                  # latest audit per platform vs a11y-baseline.json (NEW vs known)
│   │   ├── render.ts                        # the markdown GitHub shows as the run summary
│   │   ├── sessions.ts                      # session records → attempts + Sauce job links; rebuilds journeys whose session died
│   │   └── build.ts                         # report dirs → brief model (the CLI and the self-test share it)
│   │
│   ├── test-ids/
│   │   └── registry.ts                      # re-export of the app-owned registry (app/src/test-ids/)
│   │
│   ├── flows/                               # UI-driven arrange flows (earn preconditions; no seeding)
│   │   ├── onboarding.ts                    # completeOnboarding, skipToHome, skipNotificationsIfShown
│   │   ├── auth.ts                          # unlockWithPin, relaunchApp, selectAccountLandingIfPresent
│   │   ├── verify.ts                        # startVerification, enterSerialManually, completeVerification, evidence/email
│   │   ├── main.ts                          # main-stack arrange helpers
│   │   ├── onboarding-v403.ts, verify-v403.ts  # frozen walks for the shipped 4.0.3 (Setup Steps entry, pre-rework ids)
│   │   ├── onboarding-v3.ts                 # the native v3 app's steps over v3TestIDs (the v3 previous-build driver)
│   │   └── prev-build/                      # PrevBuild: the arrange half of an upgrade per lineage (current / v403 / v3); sources.ts reads upgrade-sources.json, index.ts picks the driver from PREV_VERSION
│   │
│   ├── support/
│   │   ├── context.ts                       # per-journey TestUser context (setTestUser / getTestUser)
│   │   ├── approval-routes.ts               # the route table: who decides each channel (test API or portal)
│   │   └── identity.ts                      # arrangeTestUser: a card minted for the session, or the persona the portal needs
│   │
│   ├── helpers/
│   │   ├── a11y-audit.ts                    # auditScreen(): iOS XCTest audit engine + report/roll-up (non-blocking)
│   │   ├── a11y-android.ts                  # Android heuristics: unlabeled controls, touch targets, screenshot contrast
│   │   ├── alerts.ts                        # iOS system alert acceptance (permissions, dialogs)
│   │   ├── approval.ts                      # in-person approval (as the route table says) + send-video review via the portal
│   │   ├── biometrics.ts                    # biometric simulation (Sauce Labs RDC)
│   │   ├── camera.ts                        # camera image injection + padding (photos, QR, video)
│   │   ├── card-back.ts                     # a holder's card back, rendered to scan: Code 39 serial + ICBC 3-track PDF-417
│   │   ├── deep-link.ts                     # dispatch <scheme>:// deep links (pairing / login)
│   │   ├── email.ts                         # temp-inbox email verification helper
│   │   ├── gestures.ts                      # swipe, scroll, tap-at-coordinate wrappers
│   │   ├── pairing-code.ts                  # mint pairing codes / deep links against SIT
│   │   ├── sauce.ts                         # SauceLabs-specific utilities (detection, annotations)
│   │   └── session-record.ts                # one reports/sessions/*.json per WebDriver session (spec, device, Sauce job, checkpoints)
│   │
│   └── screens/                             # action-based screen-object DSL, one file per stack
│       ├── core/
│       │   ├── BaseScreen.ts                # cross-platform element lookup, tap, wait, scroll (engine)
│       │   ├── defineScreen.ts              # role → testID descriptor + typed Screen<S>
│       │   ├── appId.ts                     # bcsc(key): wraps a key in the shared prefix
│       │   └── index.ts                     # core barrel
│       ├── onboarding.ts                    # onboarding stack descriptors
│       ├── auth.ts                          # auth / unlock stack descriptors
│       ├── verify.ts                        # verify stack descriptors (entry + card-type + method screens)
│       ├── main.ts                          # main stack descriptors (tabs, settings, contacts, account, pairing, transfer)
│       └── bcwallet.ts                      # BC Wallet variant intro screens (Preface + onboarding carousel)
│
├── test/
│   ├── bc-wallet/                           # BC Wallet variant
│   │   └── smoke.spec.ts                    # app launch + Preface/onboarding intro (default spec)
│   │
│   └── bcsc/                                # BCSC variant — per-area journey folders (globbed by --suite <area>)
│       ├── smoke.spec.ts                    # app launch + initial navigation (default spec)
│       │
│       ├── onboarding/                      # one file = one app session = one ordered journey
│       │   ├── onboarding.journey.ts        # happy-path onboarding → VerifyPrompt
│       │   ├── onboarding-detours.journey.ts # back-nav, webviews, help menu, onboarding settings, analytics decline
│       │   └── onboarding-permissions.journey.ts # notifications granted → enable path + skip-notifications branch
│       ├── auth/
│       │   ├── auth-unlock.journey.ts       # unlock, Get Help, wrong-PIN retry, lockout, background lock
│       │   └── auth-intro.journey.ts        # AuthIntro variant via the developer menu's Reset Welcome Intro
│       ├── verify/
│       │   ├── verify-entry.journey.ts      # entry spine (stops short of authorize)
│       │   ├── verify-entry-detours.journey.ts # transfer/scan/OtherID detours, refused-camera fallback, serial errors, mismatched-serial
│       │   ├── verify-resume.journey.ts     # leave/relaunch → resume routing, restart verification
│       │   ├── verified-photo.journey.ts    # photo card + send-video/live-call detours
│       │   ├── verified-non-photo.journey.ts # non-photo card (+ additional photo ID)
│       │   ├── verified-combined.journey.ts # combined card + login/deep-link/transfer/contacts/account
│       │   ├── verified-non-bcsc.journey.ts # non-BCSC (two IDs + address + email)
│       │   ├── send-video-approved.journey.ts # send-video end-to-end: record → upload → scripted approve → verified
│       │   ├── send-video-cancelled.journey.ts # scripted reject + agent-reason round-trip (+ over-long recording)
│       │   ├── send-video-non-photo.journey.ts # send-video from the card type that adds a photo ID first
│       │   ├── send-video-non-bcsc.journey.ts # cardless send-video through the identity-match step (inbox-dependent)
│       │   ├── video-call.journey.ts        # live call: WebRTC connect → answered by the SIT test harness (or queue-wait) → end → VerifyNotComplete (or busy/closed asserts)
│       │   └── under-12.journey.ts          # under-12 persona: restricted method set + transfer age gate
│       ├── main/
│       │   ├── unverified-main.journey.ts   # unverified tab / QRCore gating
│       │   ├── settings.journey.ts          # settings rows, developer mode off, change-PIN, auto-lock, reset/remove account
│       │   └── wallet.journey.ts            # DIDComm credential lifecycle + populated Contacts (issuer tenant)
│       │
│       ├── scan/                            # card-barcode scanning — Android + Sauce only (--suite scan; in regression)
│       │   ├── reroute-photo-card.journey.ts # non-BCSC flow reroutes when the photographed ID is a real photo card
│       │   ├── reroute-non-photo-card.journey.ts # … a real non-photo card
│       │   ├── reroute-combined-card.journey.ts  # … a real combined card
│       │   ├── reroute-second-id.journey.ts # … on the second ID
│       │   ├── serial-scanner.journey.ts    # an unrecognised barcode at the serial scanner
│       │   └── reroute-context.ts           # shared arrange for the reroute journeys
│       │
│       ├── a11y/
│       │   └── accessibility.journey.ts     # audits 28 unverified screens (--suite a11y; also in regression)
│       │
│       └── upgrade/                         # a shipped version → the current build (--suite upgradePartial / upgradeSubmitted / upgradeApproved / upgradeVerified; PREV_VERSION picks the build + driver)
│           ├── scenarios/                   # the state-preservation checkpoints, once each, parameterised by a previous-build driver
│           │   ├── verified.scenario.ts             # verify in person on prev → upgrade → verified state survives
│           │   ├── send-video-pending.scenario.ts   # submit send-video on prev → upgrade → PendingReview → approve
│           │   ├── send-video-approved.scenario.ts  # submit on prev, close the app, approve while closed → upgrade → verified
│           │   ├── in-person-pending.scenario.ts    # in-person code shown, not approved → upgrade → resume → approve
│           │   ├── in-person-approved.scenario.ts   # code shown, app closed, approved while closed → upgrade → verified
│           │   ├── non-bcsc-partial.scenario.ts     # 2 docs+address+email on prev → upgrade → resume to method (completion deferred)
│           │   ├── resume-serial.scenario.ts        # serial saved → upgrade → resume onto EnterBirthdate
│           │   └── resume-capture.scenario.ts       # document photographed, no number → upgrade → resume onto EvidenceIDCollection
│           ├── upgrade-unverified.spec.ts           # 4.1.x: onboard on prev → install current → unlock + settings persist
│           ├── upgrade-unverified-v403.spec.ts      # the same on the shipped 4.0.3 via its frozen pre-rework onboarding
│           ├── upgrade-unverified-v3.spec.ts        # the native v3 app, unverified → current: account + PIN survive, verification can start
│           └── upgrade-*.spec.ts                    # one-describe wrappers, one per scenario: defineXUpgrade(prevBuildFromEnv())
│
├── assets/                                  # test images for camera injection
│   ├── README.md
│   ├── USERS.md                             # the fixed SIT personas (Scooby-Doo themed; legacy)
│   └── images/                              # ID, driver's licence, and passport photos
│
├── logs/                                    # Appium logs (gitignored)
├── reports/                                 # JUnit + Allure output + failure screenshots (gitignored)
│
└── apps/                                    # local app binaries (gitignored)
    ├── .gitkeep
    └── README.md
```
