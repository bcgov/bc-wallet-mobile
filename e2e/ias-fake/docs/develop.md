# Develop

## Run it

Needs Node 24 and Yarn 4 (`corepack enable`). The fake is its own Yarn project, so run these in `e2e/ias-fake`.

```sh
yarn install
yarn dev                 # watch mode on http://localhost:3000
```

`yarn dev` empties `dist`, compiles once, then runs `tsc --watch` beside `node --watch`. The app restarts when tsc rewrites JavaScript it loads, and every restart resets in-memory state. tsc diagnostics, type errors and some syntax errors alike, are printed and the app restarts on whatever tsc emitted. `Failed running 'dist/main.js'` appears only when Node can't load or run the emitted JavaScript, and it clears once that is fixed. If the first compile produces no `dist/main.js`, `yarn dev` exits non-zero. `yarn start:debug` is the same with an inspector on `127.0.0.1:9229`; `yarn start` builds and runs once.

Running `yarn build` in the checkout that runs `yarn dev` restarts the app, and `Cannot find module …/dist/main.js` appears for a moment while `dist` is rebuilt. It heals itself within seconds; if health doesn't come back, restart `yarn dev`.

To run it in Docker, see [Run in Docker](../README.md#run-in-docker). `yarn dev` holds port 3000, so only one checkout runs it at a time; the tests don't need it.

## Configuration

| Env var           | Default | Meaning                                                                                             |
| ----------------- | ------- | --------------------------------------------------------------------------------------------------- |
| `PORT`            | `3000`  | Listen port                                                                                         |
| `PUBLIC_BASE_URL` | unset   | Override for the base of every advertised URL. Unset: built from each request's protocol and `Host` |
| `GIT_SHA`         | `dev`   | Reported by `/__fake/version`; the Docker build takes it as a build arg                             |

Leave `PUBLIC_BASE_URL` unset unless the fake sits behind something that rewrites `Host` without `X-Forwarded-Host`.

## Endpoints

- `GET /__fake/health`: 200 when up.
- `GET /__fake/version`: `{ version, sha }`.
- `GET /device/.well-known/openid-configuration`: the discovery document.
- `GET /cardtap/v3/status/{ios|android}/mobile_card`, `GET /cardtap/v3/terms`: server status and terms of use.
- `POST /cardtap/v3/mobile/assertion`: log in to a service with a pairing code. Takes the form field `assertion` (a JWT signed by the device, decoded and never verified; its `challenge` claim is the code) and the access token as the bearer. A known code answers 200 with the service's client metadata (always Sample Service Alpha) and is spent; an unknown or spent code answers 404, a missing or unknown bearer 401, and an unreadable `assertion` 400, all with empty bodies. Issue a code first with `POST /__fake/pairing-codes`. The catalogue names `pairing_unsupported_os` and the five synthetic pairing codes bind to the route `login_assertion`.
- `DELETE /cardtap/v3/devices/{client_id}/pairings`: forget all pairings. 200 with an empty body for a live access token, 401 without one. The fake keeps no pairings. The route is named `cardtap_pairings_delete`.
- `POST /device/nonces/android`: the Android attestation nonce.
- `POST /device/devicecode`: device authorization, form-encoded. With `card_serial_number` and `birth_date` it looks up a card; with `id_token_hint` and neither, it registers a non-BCSC applicant from the hint's claims, decoded and never verified. With none of the three it is the account-transfer form: it answers `device_code`, `user_code`, `expires_in` and `verification_options` `self`, and the code has no identity until an attestation links it. `POST /device/barcodes/{client_id}`: the same card lookup from JSON `{barcodes}`: the serial is the `CODE_128` entry's `value`, the birthdate the `PDF_417` entry's `birthdate`. It is attributed to the path's client, so a per-client scenario on the route `barcodes` reaches it.
- `POST /device/token`: the `urn:ietf:params:oauth:grant-type:device_code` and `refresh_token` grants.
- `GET /device/userinfo`: the userinfo JWT, signed then encrypted to the client's key (`application/jwt`). `GET /device/picture`: the placeholder profile picture (`image/jpeg`). Both take `Authorization: Bearer <access_token>`.
- `GET /device/clients/metadata`: `{ clients: [...] }`, the BCSC account client and three sample services the Services tab lists. Takes `Authorization: Bearer <access_token>`. The route is named `client_metadata` for scenarios, and the `login_rejected_*` catalogue names also bind to it.
- `GET /account`, `GET /account/embedded/devices`: the account WebView pages, plain "ias-fake" HTML. `/account` is public and static, and needs no bearer. The devices page lists the devices registered to the token's identity: it takes `Authorization: Bearer <access_token>` and answers an HTML 401 without one. The routes are named `account` and `account_devices` for scenarios.
- `POST /device/attestations`, `GET /device/attestations/{jti}`: account transfer between devices. The new device posts the old device's QR JWT (form `client_id`, `device_code`, `attestation`, `client_assertion_type`, `client_assertion`, no bearer): exactly 201 and an empty body when it is accepted, 400 and an empty body for any refusal. The JWT's structure and expiry are checked, never its signature, and each `jti` is single use per old device. The new device's `device_code` token exchange, with no `code`, then succeeds with the old device's identity. The old device polls `GET` with its access token: 404 until its QR is used, 200 on every poll after, 400 when its mobile app is not Activated. The routes are named `attestations` and `attestations_status`.
  - **Enrol, then mint.** `POST /__fake/attestations` only mints; it creates no client or persona. A single-device spec first enrols a simulated old device over HTTP, then calls the helper:
    1. `POST /device/register`
    2. `POST /device/devicecode` with a card
    3. `POST /test/idv/v1/verifications/{usercode}/decision` with `APPROVE`
    4. `POST /device/token`
    5. `POST /__fake/attestations?client_id=<old>`
  - **Recovery after a failed exchange.** Retrying only `POST /device/token` with the same device code succeeds. Posting the attestation again answers 400: the same QR is a replay, and a rotated QR meets a code that is no longer Pending. What the app's rescan does is under [Account transfer](fault-catalogue.md#account-transfer).
  - **Latency on the POST.** A socket that closes during the hold cancels it before the handler runs, so nothing is spent. A response lost after the handler completes leaves the QR spent and the code approved; only the token retry recovers it. The GET is read-only, so neither case matters there.
- `POST /evidence/v1/emails`, `PUT /evidence/v1/emails/{id}`: add an email address and confirm it, as the app's email screen does. Both take the app's pre-verification JWT as the bearer: its `client_id` and `device_code` claims must name a device code from `POST /device/devicecode`. Nothing is verified about the JWT and no email is sent: **the confirmation code is always `123456`**. The app's "send new code" is a second `POST`, which replaces the pending verification and its id. A confirmed address is stored on the registration, so only that client's next device authorization and userinfo return it (masked in device authorization), not another client's for the same persona. The routes are named `evidence_email_create` and `evidence_email_confirm` for scenarios, e.g. `{"route":"evidence_email_create","client_id":"<id>","fault":{"status":429,"headers":{"Retry-After":"600"}},"lifetime":"once"}`.
- The send-video routes: `GET /evidence/metadata` (no bearer), `POST /evidence/v1/verifications`, `GET /evidence/v1/verifications/{id}/prompts`, `PUT`, `GET` and `DELETE /evidence/v1/verifications/{id}`, `POST /evidence/v1/photos`, `/videos` and `/documents`, and `PUT` to the `upload_uri` each returns. Every `/v1` route takes the pre-verification JWT, as the email routes do. Uploaded bytes are discarded: only a digest, size and content type are kept. A submitted verification stays `pending` until the user cancels it or a `SEND_VIDEO` decision on the Test API decides it; the status then answers `verified`, or `cancelled` with the agent's `status_message`. **Verification create reads no body**: the app posts the JSON literal `null`, which the framework's strict parser would refuse, so a startup middleware in `src/configure-app.ts` drains that one POST (an exact match on `POST /evidence/v1/verifications`). The same middleware keeps the body parsers off `PUT /evidence/v1/uploads/{ref}`, so an upload is measured as raw bytes whatever its `Content-Type`. Once the device code is approved or completed, photos, videos, documents and uploads answer 409. The route names are `evidence_metadata`, `evidence_verification_create`, `evidence_verification_prompts`, `evidence_verification_submit`, `evidence_verification_status`, `evidence_verification_cancel`, `evidence_photo_create`, `evidence_video_create`, `evidence_document_create` and `evidence_upload`. The `evidence` route name (`IasRoute.Evidence`) tags no handler, so a scenario set on it is accepted but never fires; use these ten. A scenario fault on `evidence_verification_create` with status 401, or on an upload route with status 409, puts the app in its session-expired and already-approved states.
- `POST /video/v2/sessions`, `PUT` and `DELETE /video/v2/sessions/{id}`, `POST /video/v2/sessions/{id}/calls`, `PUT /video/v2/sessions/{id}/calls/{client_call_id}`, `GET /video/v2/destinations`, `GET /video/v2/service_hours`: the video API behind the app's live-call screens. The fake runs no call: the media call is out of scope.

  - **Bearer:** no route checks it. The app sends its pre-verification JWT on all seven; the fake reads it only to attribute the call to a client. Session create is attributed to the body's `client_id`, which wins over a bearer; the other six routes are attributed to the bearer's `client_id` claim; a call with neither is unattributed.
  - **Route names:** `video_session_create`, `video_session_update`, `video_session_delete`, `video_call_create`, `video_call_update`, `video_destinations`, `video_service_hours`. The `video` route name (`IasRoute.Video`) tags no handler, so a scenario set on it is accepted but never fires; use these seven.
  - **Checks:** a missing required value, or a session id that is not a whole number, answers 400, and nothing else is checked.
  - **What the app does with these routes** (401 replay, when it fetches, what it reads as busy or closed) is under [Video routes](fault-catalogue.md#video-routes).
  - **Closed screen:** set it for every caller with [`/__fake/service-hours`](#live-call-hours). To close for one client only, use the fault below, which works for the app as it sends its bearer; `"global":true` in place of `client_id` reaches every caller, with or without one. A scenario on `video_service_hours` wins over the setting, and `DELETE /__fake/service-hours` does not remove it.

    ```sh
    curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
      -d '{"route":"video_service_hours","client_id":"<id>","fault":{"status":200,"body":{"time_zone":"America/Vancouver","regular_service_periods":[],"service_unavailable_periods":[]}},"lifetime":"sticky"}'
    ```

  - **Other raw faults:**
    - On `video_session_create`: 503 with an HTTP-date `Retry-After` and `{"message":"Service Unavailable"}`; the same 503 without `Retry-After`; or 553 `{"message":"Max active video sessions has been exceeded."}`. Which the app reads as closed and which as busy is under [Video routes](fault-catalogue.md#video-routes).
    - No queue: 200 `[]` on `video_destinations`.
    - Session already ended: 404 `{"message":"Video session is not in an active state. Current status: SESSION_ENDED"}` on `video_session_delete`. A `message` containing `SESSION_TIMED_OUT` is read the same way; any other 404 is not.

- `/__fake/scenarios`, `/__fake/requests`, `/__fake/reset`: fault injection, the request log and reset. See [Control API](#control-api).
- `/__fake/clients`, `/__fake/catalogue`, `/__fake/ui`: the clients the fake holds, the fault catalogue, and a page and a CLI that drive the control API. See [Control API](#control-api), [CLI](#cli) and [Web page](#web-page).
- `/__fake/app-versions`: read, set and restore the app versions the status call reports. See [Control API](#control-api) and [App updates](#app-updates).
- `/__fake/service-notice`: read, publish and clear the service notice the status call carries. See [Control API](#control-api) and [Service notice](#service-notice).
- `/__fake/service-hours`: read, set and restore the live call hours and closures the video service reports. See [Control API](#control-api) and [Live call hours](#live-call-hours).
- `/__fake/device-limit`: read, set and restore the device limit the id_token reports. See [Control API](#control-api) and [Device limit](#device-limit).
- `POST /__fake/pairing-codes`: issue a pairing code a spec can type in or post as the assertion's `challenge`. See [Control API](#control-api).
- `POST /__fake/attestations`: mint the QR JWT of an enrolled old device, so a single-device spec can test the new device's side. See [Control API](#control-api) and the enrol-then-mint steps above.
- `PUT /__fake/token-lifetime`: set one client's refresh-token lifetime in seconds, so a test can reach the app's credential-expired and renewal paths. The query is exactly one of `client_id` and `usercode`; the body is `{ "refresh_token_seconds": n }`, an integer from 1 to 157,680,000 (the five-year default). Set it before the app exchanges its device code: refresh tokens are never rotated, so a token already issued keeps its `exp`. The app expires a token a little before its `exp`, so choose a lifetime longer than that margin ([Access-token refresh](fault-catalogue.md#access-token-refresh)). Userinfo `card_expiry` follows the grant, so a short lifetime can also put the card in the expiring or expired window; to test token expiry on its own, first set a later mobile-app expiry with `POST /test/idv/v1/accounts/mobile-app/{usercode}/expiry`. A reset clears it. See [Control API](#control-api).
- `POST /test/idv/v1/accounts`, `POST /test/idv/v1/verifications/{usercode}/decision`, `POST /test/idv/v1/accounts/mobile-app/{usercode}/status`, `POST /test/idv/v1/accounts/mobile-app/{usercode}/expiry`, `POST /test/idv/v1/registrations/{usercode}/email-verification/complete`, `POST /test/idv/v1/accounts/{usercode}/card-status`, `POST /test/idv/v1/accounts/{usercode}/card-renewal`, `POST /test/idv/v1/accounts/{csn}/address-update`, `POST /oauth2/token`: the IAS e2e test API. See [Test API](#test-api).
- Any route the fake doesn't serve: 404 `{"error":"not_implemented"}`, logged at warn level with the method, path and body shape.

Every request that finishes is logged to stdout with method, path, status and duration. A call that a scenario ends without a response logs one `Scenario` line instead: `drop`, `hang`, or `latency abandoned` for a delayed call that ends before its handler runs.

## Modules

| Module                 | Paths                                                                                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health`               | `/__fake/health`, `/__fake/version`                                                                                                                                                           |
| `discovery`            | `/device/.well-known/openid-configuration`                                                                                                                                                    |
| `crypto`               | `/device/jwk`; signing and JWE for other modules                                                                                                                                              |
| `registration`         | `/device/register/...`, `/device/nonces/:os`                                                                                                                                                  |
| `device-authorization` | `/device/devicecode`, `/device/barcodes/:client_id`                                                                                                                                           |
| `token`                | `/device/token`, `/__fake/token-lifetime`, `/__fake/device-limit`                                                                                                                             |
| `userinfo`             | `/device/userinfo`, `/device/picture`                                                                                                                                                         |
| `client-metadata`      | `/device/clients/metadata`                                                                                                                                                                    |
| `account`              | `/account`, `/account/embedded/devices`                                                                                                                                                       |
| `attestation`          | `/device/attestations`, `/device/attestations/:jti`, `/__fake/attestations`                                                                                                                   |
| `device-registrations` | no routes; which identity a device belongs to, whether its app is active, and the approve, decline and complete transitions of a registration, for other modules                              |
| `bearer-auth`          | no routes; the `Authorization: Bearer` pattern, access-token liveness, the bearer 401 and the selector-to-client step, for other modules                                                      |
| `cardtap`              | `/cardtap/v3/status/...`, `/cardtap/v3/terms`, `/cardtap/v3/mobile/assertion`, `/cardtap/v3/devices/{id}/pairings`, `/__fake/pairing-codes`, `/__fake/app-versions`, `/__fake/service-notice` |
| `evidence`             | `/evidence/metadata`, `/evidence/v1/...`                                                                                                                                                      |
| `video`                | `/video/v2/...`, `/__fake/service-hours`                                                                                                                                                      |
| `scenarios`            | `/__fake/scenarios`, `/__fake/requests`, `/__fake/reset`, `/__fake/clients`, `/__fake/catalogue`, `/__fake/ui`                                                                                |
| `test-api`             | `/test/idv/v1/...`, `/oauth2/token`                                                                                                                                                           |

Advertised in discovery but owned by no module yet: `/device/authorize`, `/device/events`, `/device/services`, `/credentials/v1/person`.

## Shared building blocks

- **Stores** (`src/common/store`): `AppVersionStore`, `AttestationStore`, `ClientStore`, `DeviceCodeStore`, `DeviceLimitStore`, `IdentityStore`, `PairingCodeStore`, `ServiceHoursStore`, `ServiceNoticeStore`, `TokenStore`. Each is an abstract class (the DI token) with an in-memory implementation, provided globally by `StoreModule`. Inject by type. `StoreResetService` resets them all, or one client's state.
- **Advertised URLs** (`src/common/public-url`): inject `PublicUrlService` and call `urlFor(req, '/device/token')`.
- **Route names** (`src/common/route-name`): tag each IAS handler with `@RouteName(IasRoute.Token)` so scenarios can target faults by name.

## Control API

Test-only and in-memory, so it takes no authentication. A scenario applies a fault to a route (by its `RouteName`): it replaces the response, or disturbs the transport; the request log records the calls that reach a tagged handler.

| Call                            | Selector                                                                                        | Effect                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /__fake/scenarios`         | body: exactly one of `client_id`, `usercode`, `global: true`                                    | Sets the scenario for that target and route, replacing any earlier one. Returns it.                                                                                                                                                                                                                                                                               |
| `GET /__fake/scenarios`         | query: none, or one of `client_id`, `usercode`, `global=true`                                   | Lists active scenarios, with `remaining` (null when sticky).                                                                                                                                                                                                                                                                                                      |
| `DELETE /__fake/scenarios`      | query: exactly one of `client_id`, `usercode`, `global=true`                                    | Clears that target's scenarios.                                                                                                                                                                                                                                                                                                                                   |
| `POST /__fake/reset`            | query: none, or one of `client_id`, `usercode`                                                  | Resets that client's stores, scenarios and log. With no target and no body, resets everything, restores the app versions, the live call hours and the device limit and clears the service notice. It first ends the delayed or hung calls in that scope.                                                                                                          |
| `GET /__fake/requests`          | query: exactly one of `client_id`, `usercode`, `unattributed=true`                              | The log, newest first: `time`, `method`, `route`, `path`, `status`, `scenario`.                                                                                                                                                                                                                                                                                   |
| `GET /__fake/clients`           | none                                                                                            | The clients the fake holds, newest call first: `{ clients: [{ client_id, client_name, enrolled, last_call }] }`. `enrolled` is true once an Approved or Completed device code binds the client to an identity. A reset of the client removes it.                                                                                                                  |
| `GET /__fake/catalogue`         | none                                                                                            | Every route name with the named faults valid on it, and each fault's `status`: `{ routes: [{ route, faults: [{ name, status }] }] }`. It is what `PUT /__fake/scenarios` accepts by name.                                                                                                                                                                         |
| `POST /__fake/pairing-codes`    | query: exactly one of `client_id`, `usercode`                                                   | Issues a pairing code for that client: 201 `{ pairing_code, client_ref_id, client_name }`. Any client may redeem it once; a reset of that client drops it. Absent from every `/__fake/requests` bucket.                                                                                                                                                           |
| `POST /__fake/attestations`     | query: exactly one of `client_id`, `usercode`                                                   | Mints the QR JWT that client's old device would show: 201 `{ attestation, jti, url, expires_in }`. The client must already be enrolled and approved (404 `unknown_client` for an unknown client, 409 `client_not_enrolled` before approval); nothing is created. Absent from every `/__fake/requests` bucket.                                                     |
| `PUT /__fake/token-lifetime`    | query: exactly one of `client_id`, `usercode`                                                   | Sets that client's refresh-token lifetime from body `{ "refresh_token_seconds": n }` (1 to 157,680,000); returns `{ client_id, refresh_token_seconds }`. Applies to the next device_code exchange, so set it first. A reset clears it. Absent from every `/__fake/requests` bucket.                                                                               |
| `GET /__fake/app-versions`      | none                                                                                            | The versions the status call reports: `{ ios: { min_build, supported_versions }, android: { min_build, supported_versions } }`.                                                                                                                                                                                                                                   |
| `PUT /__fake/app-versions`      | JSON body: `min_build`, `supported_versions` or both, and an optional `os` (`ios` or `android`) | Sets them on that platform, or on both. A value left out keeps each platform's own. `min_build` is an integer from 1 to 2,147,483,647. `supported_versions` is a non-empty list of dotted numbers, each at most 16 characters, lowest first. Bad input answers 400 and changes nothing. Returns the same view as the `GET`.                                       |
| `DELETE /__fake/app-versions`   | query: none, or `os=ios` or `os=android`; no body                                               | Restores the default versions, on that platform or both: 204.                                                                                                                                                                                                                                                                                                     |
| `GET /__fake/service-notice`    | none                                                                                            | The notice published on each platform: `{ ios, android }`, each `null` or `{ message, contact_link? }`.                                                                                                                                                                                                                                                           |
| `PUT /__fake/service-notice`    | JSON body: `message`, and optional `contact_link` and `os` (`ios` or `android`)                 | Publishes the notice on that platform, or on both, replacing the whole notice. `message` is a non-blank string of at most 512 characters. `contact_link` is an absolute `http://` or `https://` URL with a host right after `//` and no spaces, backslashes or control characters. Bad input answers 400 and changes nothing. Returns the same view as the `GET`. |
| `DELETE /__fake/service-notice` | query: none, or `os=ios` or `os=android`; no body                                               | Clears the notice, on that platform or both: 204.                                                                                                                                                                                                                                                                                                                 |
| `GET /__fake/service-hours`     | none                                                                                            | The live call hours now in force, as `GET /video/v2/service_hours` reports them.                                                                                                                                                                                                                                                                                  |
| `PUT /__fake/service-hours`     | JSON body: `regular_service_periods`, `service_unavailable_periods` or both                     | Replaces both lists; a list left out takes its default. Bad input answers 400 and changes nothing. Returns the same view as the `GET`.                                                                                                                                                                                                                            |
| `DELETE /__fake/service-hours`  | no query and no body                                                                            | Restores the default hours: 204.                                                                                                                                                                                                                                                                                                                                  |
| `GET /__fake/device-limit`      | none                                                                                            | The device limit now in force: `{ max_devices }`.                                                                                                                                                                                                                                                                                                                 |
| `PUT /__fake/device-limit`      | JSON body: `max_devices`                                                                        | Sets the limit every id_token issued afterwards reports, an integer from 1 to 2,147,483,647. Bad input answers 400 and changes nothing. Returns the same view as the `GET`.                                                                                                                                                                                       |
| `DELETE /__fake/device-limit`   | no query and no body                                                                            | Restores the default of 5: 204.                                                                                                                                                                                                                                                                                                                                   |

The clients list holds registered clients only, and `client_name` is null when the client sent none. A caller whose id the fake does not hold (an app that kept its old id across a restart) has logged calls but is not listed: read them with `yarn fake requests --client <id>`. The catalogue lists a route even when it has no handler (`services`, `evidence`, `video` and `credential` today), and a scenario on such a route never fires. `/__fake/clients`, `/__fake/catalogue` and `/__fake/ui` are never faulted or logged.

A scenario body is `{ route, <target>, fault, lifetime }` or `{ route, <target>, sequence }`:

- `fault` is `{ status, body?, headers?, date_skew_minutes? }`, a [transport fault](#transport-faults) such as `{ "kind": "drop" }`, a [crypto or clock fault](#crypto-and-clock-faults) such as `{ "kind": "jwe_bad_tag" }`, a [patch fault](#patch-faults) such as `{ "kind": "patch", "merge": { "expires_in": 60 } }`, or the name of a catalogue fault such as `"card_expired"` (also valid as a `sequence` step; `"pass"` is reserved). A name is accepted only on the routes the [fault catalogue](fault-catalogue.md) lists for it. `status` is 200 to 599, and a 204, 205 or 304 takes no `body`. A string body is sent as is (`text/plain` unless a `Content-Type` header says otherwise); any other body is sent as JSON.
- `lifetime` is `"sticky"`, `"once"` or `{ "calls": N }`, and has no default. A `sequence` is up to 100 steps, each a fault or `"pass"`, e.g. `[fault, fault]` fails twice, then succeeds.
- `route` is an `IasRoute` name or a module-local `RouteName`. A name not known is rejected with 400. An `IasRoute` whose handler is not built yet is accepted but cannot fire.
- A scenario for a client wins over a global one on the same route.

Every selector is validated strictly: an unknown key, an empty or repeated value or more than one selector answers 400 and changes nothing. So does a request body on reset (even `{}`, whatever its content type) and a query string on `PUT`. A `usercode` resolves to its client when the scenario is set, so the scenario stays under that `client_id` after the code is consumed.

A call is attributed to a client from unverified values: a `usercode` path parameter first (matched upper-cased with spaces and dashes removed, as in every selector), then a non-empty `client_id` path parameter (the barcode lookup's, read as given), then form `client_id`, the client assertion `iss`, a registration access token the fake holds, and the bearer's `client_id` or `azp` claim. Any other bearer is unattributed and is logged under `unattributed=true`: an opaque one, or a registration access token the fake no longer holds.

Only calls to `RouteName`-tagged handlers are logged. Unmatched-route 404s, guard rejections and `/__fake/*` calls are not, and bodies are never recorded. Each client, and the unattributed bucket, keeps its newest 200 entries; the number of clients logged is unbounded until a reset or restart. `status` is `null` while a call is in flight, or if the connection closes before the response finishes. A call that a scenario drops, hangs or abandons stays `null` and carries its `scenario` id.

```sh
# The next discovery call answers 503, then discovery works again.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"discovery","global":true,"fault":{"status":503},"lifetime":"once"}'

# The next card lookup (any client) is locked out for 10 minutes: a 503 with Retry-After.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"device_authorization","global":true,"fault":"birthdate_lockout","lifetime":"once"}'
```

### Recipes

Four situations come up often. Each is one `PUT /__fake/scenarios`, using the [fault catalogue](fault-catalogue.md) or a raw fault.

```sh
# Outage: every client sees the status call answer "unavailable" until it is cleared.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"cardtap_status","global":true,"fault":"outage","lifetime":"sticky"}'

# Clock skew: the status call's Date is 10 minutes ahead.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"cardtap_status","global":true,"fault":{"kind":"date_skew","minutes":10},"lifetime":"sticky"}'

# Birthdate lockout: card lookups for one client answer 503 with Retry-After: 600, until cleared.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"device_authorization","client_id":"my-client","fault":"birthdate_lockout","lifetime":"sticky"}'

# Flaky token: the next two token calls for one client answer 503, then the token route works.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"token","client_id":"my-client","sequence":[{"status":503,"headers":{"Cache-Control":"no-store","Pragma":"no-cache"}},{"status":503,"headers":{"Cache-Control":"no-store","Pragma":"no-cache"}}]}'

# Clear them.
curl -X DELETE 'localhost:3000/__fake/scenarios?global=true'
curl -X DELETE 'localhost:3000/__fake/scenarios?client_id=my-client'
```

- **Status recipes are global:** the app's ordinary status call carries no bearer, so only a `global` scenario reaches it; a client-targeted one is accepted but never fires. Outage and clock skew both set `cardtap_status`, so the second `PUT` replaces the first.
- **Clock skew timing:** set the skew before the status call you want skewed, and fetch status again after clearing it. Why, and how much skew to use, is under [Clock skew](fault-catalogue.md#clock-skew).
- **Birthdate lockout is sticky:** every matching card lookup gets a new `Retry-After: 600` until it is cleared. Clear it with `DELETE /__fake/scenarios` for the same target, which clears all of that target's scenarios, or with `/__fake/reset`. Clearing the scenario stops new 503s; the app's own wait is under `birthdate_lockout` in [the fault catalogue](fault-catalogue.md#device-authorization-device_authorization). For a single lockout, use the `once` recipe in [the fault catalogue](fault-catalogue.md#set-a-named-fault).
- **Flaky token sets its own headers:** a raw fault skips the token controller, which sets the cache headers on a real token response, so the recipe sets them on each step.
- **Parallel QA:** a sticky global scenario affects every device on the instance, and `DELETE ?global=true` clears every global scenario, so parallel runs should each use their own fake instance.

### App updates

The app reads a minimum build and a list of supported versions from the status call. Set them with `/__fake/app-versions`. Each example starts from the defaults, so restore between them: `min_build` stays set, and a mandatory update wins over an optional one.

```sh
# Mandatory: an iOS build below 99999 must update.
curl -X PUT localhost:3000/__fake/app-versions -H 'Content-Type: application/json' \
  -d '{"os":"ios","min_build":99999}'

# Restore the defaults.
curl -X DELETE localhost:3000/__fake/app-versions

# Optional: both platforms list a newer version.
curl -X PUT localhost:3000/__fake/app-versions -H 'Content-Type: application/json' \
  -d '{"supported_versions":["1.0.0","99.0.0"]}'

# Restore the defaults.
curl -X DELETE localhost:3000/__fake/app-versions
```

- **Mandatory update on a device:** cold launch a BCSC build. The app decides on the update screen only then.
- **Optional update on a device:** returning to the foreground is enough to show the banner. Once dismissed, it stays hidden for 24 hours (`app/src/bcsc-theme/state/banners/banner-dismissal.ts`).
- **Not tested here:** no automated test covers the app's own screens.

### Service notice

The service can be up and still have a message for users. Publish one with `/__fake/service-notice`:

```sh
# Publish on both platforms, with the notice's own page.
curl -X PUT localhost:3000/__fake/service-notice -H 'Content-Type: application/json' \
  -d '{"message":"Sign-in is slow this morning.","contact_link":"https://example.com/notice"}'

# Clear it.
curl -X DELETE localhost:3000/__fake/service-notice
```

- **In the app:** a warning banner on Home and account landing, which opens the Service Notice screen. That screen shows the message and opens the contact link, which is sent as given. Without a `contact_link` the app gets the usual contact-us address, which the fake doesn't serve, so testing the link needs a `contact_link` the device can reach.
- **When the app sees it:** at launch, and on return to the foreground.
- **Outage wins:** the `outage` fault answers `unavailable` with its own message while a notice is published.
- **Not tested here:** no automated test covers the app's own screens.

### Live call hours

The video service reports every day from 00:00 to 23:59, with no closures. To see the app's closed screen, or a holiday or maintenance notice, set the hours with `/__fake/service-hours`:

```sh
# Close the service, whatever the time of day.
curl -X PUT localhost:3000/__fake/service-hours -H 'Content-Type: application/json' \
  -d '{"regular_service_periods":[]}'

# A holiday that covers the next hour. The regular hours go back to the default.
now=$(date +%s)
curl -X PUT localhost:3000/__fake/service-hours -H 'Content-Type: application/json' \
  -d "{\"service_unavailable_periods\":[{\"start_date\":$now,\"end_date\":$((now + 3600)),\"reason\":\"HOLIDAY\",\"reason_description\":\"Family Day\"}]}"

# Restore the default hours.
curl -X DELETE localhost:3000/__fake/service-hours
```

- **Set them first:** before opening the verification method screen. The app fetches the hours when that screen mounts and reuses them on the live call tap (`useVerificationMethodModel.tsx`).
- **Closures:** one that spans now reads as closed (`service-hours-formatter.ts`). Every closure is listed under the hours, current or not, and `MAINTENANCE` also shows its start and end times.
- **Empty regular periods:** the app reads them as closed, and shows its built-in "Monday to Friday, 7:30am - 5:00pm" text.
- **Shapes:** a regular period is `{start_day, end_day, start_time, end_time}`, with days `MONDAY` to `SUNDAY` and times `HH:mm` (`24:00` is refused). A closure is `{start_date, end_date, reason, reason_description}`, with dates in seconds since the epoch and `reason` `HOLIDAY` or `MAINTENANCE`.
- **PUT** needs at least one of the two lists; the other takes its default. `time_zone` is read-only, so leave it out.
- **Parallel QA:** the setting is one per fake instance, so parallel runs each use their own.
- **Device authorization:** its `video_service_hours` is not changed.

### Device limit

Every id_token reports a device limit, 5 unless set, and the app shows a banner once a person's device count reaches it. With one enrolled phone, set the limit to 1:

```sh
# The limit now in force.
curl localhost:3000/__fake/device-limit

# One device reaches the limit.
curl -X PUT localhost:3000/__fake/device-limit -H 'Content-Type: application/json' \
  -d '{"max_devices":1}'

# Restore the default of 5.
curl -X DELETE localhost:3000/__fake/device-limit
```

- **The app sees a new limit only at its next id_token.** The limit is only in the id_token, and returning to the foreground does not fetch one.
- **Already enrolled:** close the app, open it and unlock. With a valid enrolled account, an unlock refreshes the tokens (`useSecureActions.tsx`), and Home reads the new id_token. If the refresh can't succeed (the refresh token is missing or expired, or the fake can't be reached), a closed and reopened app has no id_token, so it knows no limit and shows no banner until a refresh succeeds.
- **Not yet enrolled:** set the limit first. Account setup ends with a forced refresh (`useVerificationResponseViewModel.tsx`), so the banner is on Home when it first opens.
- **The banner:** on Home only (`useBanners.tsx`), when `bcsc_devices_count >= bcsc_max_devices` (`device-limit.ts`). Removing the message from the review-devices sheet hides it for 30 minutes on a dev build and 30 days on a release build (`banner-dismissal.ts`).
- **The count is real:** a suspended or expired device is not counted.
- **Reported only:** no registration is refused. To see the app's refusal, use the `too_many_mobile_cards` fault.
- **Parallel QA:** there is one limit per fake instance.

### CLI

`yarn fake <command>` drives the control API from the checkout. It has no dependencies: Node runs `src/app/scenarios/cli/fake.ts` by stripping types. `--url` is the fake's origin (no path) and defaults to `http://localhost:3000`, so a running `yarn dev` is the default target: pass `--url` when you mean another fake. `--json` prints the response body as JSON, and `yarn fake --help` prints each command with an example.

| Command                                                                                                               | Example                                                                     |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `clients`                                                                                                             | `yarn fake clients`                                                         |
| `catalogue [route]`                                                                                                   | `yarn fake catalogue device_authorization`                                  |
| `scenario set --route <name> <target> (--fault <name> \| --status <n> \| --drop) (--once \| --calls <n> \| --sticky)` | `yarn fake scenario set --client 1a2b --route token --status 503 --calls 2` |
| `scenario list [<target>]`                                                                                            | `yarn fake scenario list --global`                                          |
| `scenario clear <target>`                                                                                             | `yarn fake scenario clear --client 1a2b`                                    |
| `reset (--client <id> \| --usercode <code> \| --all)`                                                                 | `yarn fake reset --client 1a2b`                                             |
| `requests (--client <id> \| --usercode <code> \| --unattributed)`                                                     | `yarn fake requests --client 1a2b`                                          |
| `pairing-code (--client <id> \| --usercode <code>)`                                                                   | `yarn fake pairing-code --usercode ABCDEFGH`                                |
| `attestation (--client <id> \| --usercode <code>)`                                                                    | `yarn fake attestation --client 1a2b`                                       |
| `token-lifetime <seconds> (--client <id> \| --usercode <code>)`                                                       | `yarn fake token-lifetime 60 --client 1a2b`                                 |
| `app-version show`                                                                                                    | `yarn fake app-version show`                                                |
| `app-version set [--os ios\|android] [--min-build <n>] [--supported <version,...>]`                                   | `yarn fake app-version set --os ios --min-build 99999`                      |
| `app-version clear [--os ios\|android]`                                                                               | `yarn fake app-version clear --os ios`                                      |
| `service-notice show [--os ios\|android]`                                                                             | `yarn fake service-notice show`                                             |
| `service-notice set --message <text> [--contact-link <url>] [--os ios\|android]`                                      | `yarn fake service-notice set --message "Sign-in is slow."`                 |
| `service-notice clear [--os ios\|android]`                                                                            | `yarn fake service-notice clear --os ios`                                   |
| `device-limit show`                                                                                                   | `yarn fake device-limit show`                                               |
| `device-limit set <n>`                                                                                                | `yarn fake device-limit set 1`                                              |
| `device-limit clear`                                                                                                  | `yarn fake device-limit clear`                                              |

`<target>` is `--client <id>`, `--usercode <code>` or `--global`. Each command makes the one call its name says; the fake refuses what is invalid, and the CLI prints the fake's own message.

- **Normal is `scenario clear`.** It clears every scenario on that target, not one route's, and a global scenario still fires for a client afterwards.
- **`reset` needs a target.** A full reset needs `--all`.
- **Exit codes:** 0 done, 1 the fake refused the request or could not be reached, 2 bad usage.
- **What it sends:** requests go only to `--url` (http or https, no credentials or path), with no cookie, token or environment variable. A client name from the fake is printed with control characters replaced.

### Web page

`/__fake/ui` is one static page, served by the fake. It calls the same `/__fake` endpoints, from the page's own address. It follows the [design system](design-system.md), light and dark following the system setting.

- **Style:** Tailwind, compiled ahead of time. Edit `src/app/scenarios/assets/control-page.css` or the page's classes, then run `yarn style:generate` to rewrite the committed `control-page.style.ts`; `control-page.style.spec.ts` fails while it is stale. The fonts and logo are served from `/__fake/ui/assets/`, and `yarn build` copies them into `dist`.

- **Clients:** name, id, enrolled and last call, plus **Every client (global)**. Pick one to see its routes, active scenarios and recent calls. Status, discovery and JWKS calls carry no client, so only a global scenario reaches them. Choosing the global entry shows a warning, and its log is the unattributed calls: a call a global fault hit appears under its own client.
- **App versions:** each platform's minimum build and supported versions, with its own **Set** button, and **Restore defaults** for both. It needs no client. **Refresh** discards a value typed but not set.
- **Service notice:** each platform's message and optional contact link, with its own **Publish** button, and **Clear** for both. An empty message field means none is published. It needs no client. **Refresh** discards a value typed but not published.
- **Device limit:** the limit every id_token reports, with **Set** and **Restore default**. It needs no client. **Refresh** discards a value typed but not set.
- **Set:** each route has a menu of its named faults, an HTTP status or a dropped connection, a once or sticky choice and a **Set** button.
- **Clear:** clears every scenario on the target, not one route's. A global scenario still fires for a client afterwards.
- **No polling:** use **Refresh**, because each `/__fake` call prints a line in the `yarn dev` output.
- **No sign-in:** anyone who can reach the address can use it, as with the rest of `/__fake`. The page is served under a policy that allows only its own scripts and style, fonts and images from its own origin, and requests to its own origin; a browser that blocks `/favicon.ico` is expected.

### Transport faults

A transport fault (the kinds in the table below, and `date_skew` under [Crypto and clock faults](#crypto-and-clock-faults)) disturbs the transport instead of replacing the response. It works on any route, takes the same targeting and lifetimes as a response fault, and can be a `sequence` step. A crypto fault is also written with a `kind`, but it is accepted only on the routes that can fire it.

| Fault                            | What the fake does on the wire                                                   |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `{ "status": 502 }`              | Any status from 200 to 599, handler skipped.                                     |
| `{ "kind": "latency", "ms": N }` | Waits N ms, then runs the real handler. There is no slow error: no `then` fault. |
| `{ "kind": "hang" }`             | Sends nothing and holds the socket. At the cap the fake destroys the socket.     |
| `{ "kind": "drop" }`             | Destroys the socket at once, with no response.                                   |
| `{ "kind": "no_date" }`          | Runs the real handler and sends its response without a `Date` header.            |

The fake guarantees, and its tests check, this table. What the app does with each is in [the fault catalogue](fault-catalogue.md#transport-faults).

A proxy or tunnel in front of the fake may answer a dropped or held connection itself, for example with a 502 or 504, and may add its own `Date`, so the app can see the proxy's response instead.

Three more faults need no new kind. A response fault already ends a call with exactly the status, headers and body given, and the handler does not run:

- Empty body with 200: `{ "status": 200 }`.
- Malformed JSON: `{ "status": 200, "headers": { "Content-Type": "application/json" }, "body": "{\"keys\":" }`.
- A wrong content type: `{ "status": 200, "headers": { "Content-Type": "text/html" }, "body": "<h1>Bad gateway</h1>" }`.

axios parses any text body as JSON whatever its `Content-Type`, and keeps unparseable text as a string without raising (`lib/defaults/index.js`, `transformResponse`; the app never overrides `transitional`). So relabelling the real body would be invisible to the app: the visible fault is a body that isn't the JSON the app expects, which these send.

Rules:

- **A fault is a response fault or a `kind` fault, never both.** An object with a `kind` is read only as a transport, crypto or patch fault, so `{ "kind": "drop", "status": 503 }` and `{ "kind": "hang", "ms": 5 }` answer 400. `latency` takes `ms`, an integer from 1 to the cap; `date_skew` takes `minutes`; `claims` takes `target`, `set`, `remove` and `exp_in`; `patch` takes `merge`; the other kinds take nothing.
- **The cap is 120 s**, above the app's 90 s request timeout so a hang outlasts it. A `latency` above it answers 400 when the scenario is set; a `hang` ends at the cap with the socket destroyed, not a 504.
- **A wait ends on the first of four things.** Its timer (a `latency` call then runs its handler, and a `hang` has its socket destroyed); the client closing the connection; a reset that covers the call, a DELETE of the client's registration, or shutdown, which destroy the socket; or arriving after shutdown has begun, which destroys the socket at once. In every case but the first, a `latency` call's handler never runs.
- **Reset ends waits first.** `POST /__fake/reset` ends the delayed and hung calls in its scope before it clears any state, so a delayed handler cannot write into state the reset has just cleared. A full reset ends every wait. With `client_id` or `usercode` it ends the waits attributed to that client; a wait with no client ends only on a full reset. A call whose handler has already started is not touched.

On `discovery` and `jwks` the app's reaction, including its server-key cache, is under [Transport faults](fault-catalogue.md#transport-faults). From the fake's tests: with `"sequence": [{ "kind": "drop" }, { "status": 503 }]` on `jwks`, the third HTTP call gets the real key set.

### Crypto and clock faults

These break tokens, keys and the clock on purpose, to test the app's validation and recovery paths. A crypto fault runs the real handler and the crypto module applies it, so the response is otherwise the usual one. It is accepted only on the routes in the table; another route answers 400 and names the routes that work.

| Fault                                                           | Routes                                                                                           | What the fake sends                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `{ "kind": "jwe_bad_tag" }`                                     | `token`, `userinfo`                                                                              | A valid JWE with one bit flipped in the authentication tag                                |
| `{ "kind": "jwe_bad_ciphertext" }`                              | `token`, `userinfo`                                                                              | One bit flipped in the first ciphertext byte, which garbles the first plaintext block     |
| `{ "kind": "jwe_wrong_key" }`                                   | `token`, `userinfo`                                                                              | Encrypted to rogue key A's public half; header `kid` unchanged                            |
| `{ "kind": "jwe_wrong_kid" }`                                   | `token`, `userinfo`                                                                              | Encrypted to the client's `keys[0]`; header `kid` is one the client never registered      |
| `{ "kind": "jwe_plain_jws" }`                                   | `token`, `userinfo`                                                                              | The signed JWS, not encrypted                                                             |
| `{ "kind": "jws_wrong_key" }`                                   | `token`, `userinfo`                                                                              | Inner JWS signed by rogue key B, header `kid` `ias-fake-rogue-signer`, encrypted as usual |
| `{ "kind": "jws_alg_none" }`                                    | `token`, `userinfo`                                                                              | Inner unsecured JWT (`{"alg":"none"}`, empty signature), encrypted as usual               |
| `{ "kind": "jwe_unsigned_claims" }`                             | `token`                                                                                          | A JWE over the claims JSON, with the usual JWE header and no `kid` claim                  |
| `{ "kind": "claims", "target"?, "set"?, "remove"?, "exp_in"? }` | target `encrypted`: `token`, `userinfo`. Target `signed`: `token`, `register`, `register_update` | The token with top-level claims overwritten or removed, or `exp` set to `iat` + `exp_in`  |
| `{ "kind": "jwks_other_key" }`                                  | `jwks`                                                                                           | `{keys: [rogue key A, published key]}`                                                    |
| `{ "kind": "registration_other_modulus" }`                      | `register`, `register_read`, `register_update`                                                   | The real response with every echoed `n` replaced by rogue key A's modulus                 |
| `{ "kind": "date_skew", "minutes": N }`                         | any                                                                                              | The real response with `Date` shifted by N minutes                                        |
| `{ "status": 401, "body": {...}, "date_skew_minutes": N }`      | any                                                                                              | A canned response with `Date` shifted by N minutes                                        |

`minutes` and `date_skew_minutes` are integers from -1440 to 1440 and not 0. `Date` cannot be set as a header.

**`claims`.** `target` is `"encrypted"` (the default: the id_token and userinfo) or `"signed"` (the access token and the registration access token).

- `set` is an object of claim name to any JSON value, sent as given. `remove` is an array of non-empty strings.
- Names are top-level claims only. There is no path syntax: a name containing a dot is a claim with that name.
- At least one edit is required: `exp_in` alone counts. A missing or empty `set` together with a missing or empty `remove` and no `exp_in` is a 400.
- `set` and `remove` may not name the same claim (400). A name repeated inside `remove` is accepted.
- `exp_in` is an integer of seconds from 1 to 315 360 000 (10 years). The fake sets `exp` = `iat` + `exp_in` on each token the fault rewrites. `iat` is read after `set` and before `remove`. Only the claim changes: the response's `expires_in` and the fake's own acceptance of the bearer do not.
- Every token gets its own `exp`, so a fault with `exp_in` can be `sticky`. This holds when each issuance supplies its own `iat`: a numeric `iat` in `set` gives every sticky token the same `exp`.
- `exp_in` is refused (400) with `exp` in `set` or in `remove`, and with an `iat` in `set` that is not a non-negative integer or whose sum with `exp_in` is not a safe integer.
- What the app does with a past, missing or shortened access-token `exp` is under [Access-token refresh](fault-catalogue.md#access-token-refresh).
- Removing a claim the token does not have is a no-op. The fault still counts as fired.
- `jti` is protected on `target: "signed"` on every route (400 if set or removed): it is what keeps two tokens minted in the same second distinct. `azp` and `client_id` are protected on `target: "signed"` on `token`, `register` and `register_update`, because later calls are attributed to a client from the bearer's `client_id` or `azp`: a rewritten value would fire another client's scenarios. `aud` is also protected on `register` and `register_update`, because the app takes its client id from it.
- `claims` corrupts a token. To put an account into a domain state (`bcsc_event`, `bcsc_reason`), use the test API.

**What the app does** with each of these, including how the clock limit works and the 401s that follow from it, is in [the fault catalogue](fault-catalogue.md#crypto-and-clock-faults) and [Clock skew](fault-catalogue.md#clock-skew).

**Rogue keys.** Two RSA-2048 pairs are generated on first use and kept for the life of the process.

- `ias-fake-rogue-jwks` (key A) is advertised by `jwks_other_key`, encrypted to by `jwe_wrong_key` and echoed by `registration_other_modulus`. Its private half never signs, so a device that cached it can verify nothing the fake sends.
- `ias-fake-rogue-signer` (key B) signs `jws_wrong_key` tokens. Its public half is never sent: it is in no JWKS or registration echo, and nothing is encrypted to it.

**Arm `jwks_other_key` first.** Set it before the JWKS fetch you are testing; a cold launch is the reliable setup. The cache conditions and how to recover are under [Transport faults](fault-catalogue.md#transport-faults).

**A faulted registration PUT still commits.** The fake has stored the submitted keys and rotated the registration access token, and the response carries the new token and the rogue modulus. If the device then deletes its new key (the key-rotation rollback, under [Crypto and clock faults](fault-catalogue.md#crypto-and-clock-faults)), the two disagree until you reset the client (`POST /__fake/reset?client_id=...`) or `DELETE` the registration, then register again.

**Targeting.** `cardtap_status`, `jwks` and POST `register` carry no client id, so a fault there fires only as `global` and hits every device on a shared instance. A crypto fault runs the handler, so a step is consumed even when the handler answers an error such as `authorization_pending`.

### Patch faults

A response fault replaces the whole body, which loses the values the app needs later, such as the `device_code` the token exchange uses. A patch fault runs the real handler and deep-merges a JSON object into its response body, so a test can change one field and keep the rest.

```json
{ "kind": "patch", "merge": { "expires_in": 60 } }
```

- Nested objects merge; any other value replaces: a scalar, an array or `null`. `null` is sent as `null`, so a key cannot be removed. `merge: {}` is accepted and changes nothing, but still runs the handler and uses up the step.
- The status and the headers the handler set are unchanged. Only the response changes: the fake's stored state (the device code's deadline, a verification) is exactly what the handler wrote.
- It is accepted only on routes whose response is a plain JSON object, never a signed or encrypted one: `barcodes`, `device_authorization` and `evidence_verification_submit`. Any other route, a missing or non-object `merge` or an unknown field answers 400 when the scenario is set.
- It takes the usual selectors, lifetimes and sequences, and the call is logged like any other scenario. A handler that answers an error sends it unpatched, and the step is still used up.

```sh
# The next device authorization for this client says the session lasts 60 seconds.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"device_authorization","client_id":"client-a","fault":{"kind":"patch","merge":{"expires_in":60}},"lifetime":"once"}'

# Every evidence submit for this usercode asks the app to extend the session by a day.
curl -X PUT localhost:3000/__fake/scenarios -H 'Content-Type: application/json' \
  -d '{"route":"evidence_verification_submit","usercode":"ABCDEFGH","fault":{"kind":"patch","merge":{"expiry_extended_by":86400}},"lifetime":"sticky"}'
```

What the app does with `expires_in` and `expiry_extended_by` is under [Patch faults](fault-catalogue.md#patch-faults).

## Test API

The IAS BCSC Mobile E2E Test API, so the e2e runner's client works against the fake with only a base URL change. No call is authenticated: an `Authorization` header is ignored.

```sh
curl -X POST localhost:3000/oauth2/token -d grant_type=client_credentials     # a dummy bearer token
curl -X POST localhost:3000/test/idv/v1/accounts -H 'Content-Type: application/json' \
  -d '{"cardType":"STANDALONE"}'                                              # {csn, birthDate, transactionId}
curl -X POST localhost:3000/test/idv/v1/verifications/ABCDEFGH/decision -H 'Content-Type: application/json' \
  -d '{"channel":"COUNTER","decision":"APPROVE"}'                             # {status: "VERIFIED"}
curl -X POST localhost:3000/test/idv/v1/accounts/mobile-app/ABCDEFGH/status -H 'Content-Type: application/json' \
  -d '{"reason":"REM123"}'                                                    # suspends, or unsuspends; empty 200
curl -X POST localhost:3000/test/idv/v1/accounts/mobile-app/ABCDEFGH/expiry -H 'Content-Type: application/json' \
  -d '{"expiryDate":"2020-01-01T00:00:00Z"}'                                  # {expiryDate}; a past date expires the app
curl -X POST localhost:3000/test/idv/v1/registrations/ABCDEFGH/email-verification/complete \
  -H 'Content-Type: application/json' -d '{"expectedEmailAddress":"a@example.test"}'  # empty 204
curl -X POST localhost:3000/test/idv/v1/accounts/ABCDEFGH/card-status -H 'Content-Type: application/json' \
  -d '{"cardEventType":"SUSPEND"}'                                            # SUSPEND, UNSUSPEND or CANCEL; empty 200
curl -X POST localhost:3000/test/idv/v1/accounts/ABCDEFGH/card-renewal -H 'Content-Type: application/json' \
  -d '{"cardExpiryDate":"2040-01-31"}'                                        # {csn, registrationProcessType}: the new serial
curl -X POST localhost:3000/test/idv/v1/accounts/C42606379/address-update -H 'Content-Type: application/json' \
  -d '{"cardAddressLine1":"1 MAIN ST","cardAddressLine2":"VICTORIA BC","city":"VICTORIA","province":"BC","postalCode":"V8W 0A0"}'  # {csn, incomingAddressUpdateId, status}
```

- `POST /test/idv/v1/accounts` creates a card identity, generating every attribute left out (a birth date for an age of 16 to 80, or within `ageFrom` to `ageTo`). The returned `csn` and `birthDate` work with `POST /device/devicecode`. A holder under 12 gets the `counter` option only; an adult `COMBO` or `STANDALONE` card offers `video_call back_check counter`, and `NONPHOTO` the default. `cardType` `NA` is refused.
- `POST /test/idv/v1/verifications/{usercode}/decision` takes the `user_code` that device authorization returned. A `COUNTER` decision stores its status, and a decline's `userMessage`, on the device code, and `POST /device/token` redeems an approval or answers a decline with that message. A registration a refresh has completed answers 400 with an empty body. `SEND_VIDEO` takes the same body and answers the same `{status}`, and decides the registration's latest submitted verification. An approval marks it `verified` and approves the device code, so `POST /device/token` issues tokens. A decline cancels it with `userMessage` as its `status_message` and leaves the device code as it was. A decision always targets the latest submission, including when the caller retries an earlier decision: a retry is a no-op only while the same submission is still the latest and the registration is not completed (decline A, the user submits B, then a retried decline of A cancels B). Repeating a decision on the latest submission answers the same 200; the opposite decision, or a registration with nothing submitted, answers 400 with an empty body. The contract answers 501 for `SEND_VIDEO`; deciding it is the fake's own addition. `LIVE_VIDEO` answers 501 with an empty body, and an unknown usercode answers 400 with an empty body.
- A request that breaks the contract answers 400 `{error, message}`.
- `POST /test/idv/v1/accounts/mobile-app/{usercode}/status` takes no status: Activated becomes Suspended and Suspended becomes Activated, and `reason` is a remedy number of 1 to 25 letters or digits. `POST .../expiry` takes `expiryDate` as `yyyy-MM-ddTHH:mm:ss` with `Z` or an offset: seconds and an offset are required and fractional seconds are refused. A date strictly before now also expires the app; the app must be Activated. Both answer 400 with an empty body for an unknown usercode, a registration that is not approved, or an app in a status the call can't act on.
- `POST /test/idv/v1/registrations/{usercode}/email-verification/complete` completes the pending verification the app started with `POST /evidence/v1/emails`, answering 204. It answers 404 for an unknown usercode or nothing pending, and 409 when `expectedEmailAddress` is not the pending address (exact match). The handler never returns or logs the address, but a body that is not valid JSON is refused by the framework's parser first, and its 400 message can quote part of the raw body. The verified email is stored on the registration, as the app's own confirm does, and the persona is unchanged.
- `POST /test/idv/v1/accounts/{usercode}/card-status` takes `cardEventType`: an Activated card can be suspended or cancelled, a Suspended one unsuspended or cancelled, and a Deactivated one changes no more. Any other pair, an unknown usercode or a persona with no card answers 400 with an empty body. Only device authorization sees it: a Suspended card answers `card_inactive` and a cancelled one `card_cancelled`. Tokens and userinfo keep answering 200, unchanged.
- `POST /test/idv/v1/accounts/{usercode}/card-renewal` takes `cardExpiryDate` and, optionally, the names, `gender`, `cardAddressLine1` and `postalCode`, and answers the new `csn` and the process. A persona from `POST /accounts` expires five years after its creation: that date for an Activated card is a `REPLACE_SERVICES_CARD`, and a later date is a `RENEW_SERVICES_CARD`. The seed personas have no expiry, so any date after today renews. A Suspended card, or a date that is neither, answers 400 with an empty body, as do a missing date, a blank attribute and an unknown gender; a wrong JSON type or a malformed date answers `{error, message}`. The old serial then answers `card_renewed` or `card_replaced`, by the process, and the usercode keeps reaching the new card.
- `POST /test/idv/v1/accounts/{csn}/address-update` takes the current serial, not a usercode, and answers `Received`. The new address shows in userinfo at once; the address as printed on the card is kept and comes back at the next renewal.
- Card state belongs to the persona, not to a client: a per-client reset leaves it, and `POST /__fake/reset` ends it.
- The usercode calls are attributed to their client, for a scenario and the request log. The address update is keyed by serial and is unattributed: only a `global` scenario reaches it, and its log entry is under `unattributed=true`.
- A call that returns an ambiguous response, such as a scenario's timeout, may or may not have changed the state: check it (or reset the client) before retrying a toggle. A card call is not undone by a per-client reset, which leaves the card state on the persona and drops the usercode mapping; only `POST /__fake/reset` does. A renewal replayed after a lost response with the same `cardExpiryDate` now matches the stored expiry, so it issues another card as a `REPLACE_SERVICES_CARD`, and tokens report `Replace`.

What each call changes for the app, which the mobile app sees on its next refresh and userinfo calls (both keep answering 200):

| Call             | id_token on the next refresh                                                                                | userinfo                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Status toggle    | this device leaves the identity's `bcsc_devices_count` and returns; event, reason and status date unchanged | no change                                                               |
| Expiry, future   | no change until that time passes; then this device leaves the identity's count                              | `card_expiry`                                                           |
| Expiry, past     | `Expire`, `Expired by System`, status date = time of the call, this device leaves the count                 | `card_expiry`                                                           |
| Email completion | no change                                                                                                   | `email`, `email_verified: true`; device authorization returns it masked |
| Card status      | no change                                                                                                   | no change (device authorization: `card_inactive`, `card_cancelled`)     |
| Card renewal     | `Renewal` or `Replace` with the call's time; a Suspended app is activated                                   | the new names and gender, and the printed address                       |
| Address update   | no change                                                                                                   | `address`                                                               |

The state belongs to the client and lasts until it is deleted or reset.

To point the runner at the fake: the client refuses `http://`, so `IAS_TEST_API_HOST` must be a trusted HTTPS origin in front of the fake (the fake has no TLS of its own); `IAS_TEST_API_CLIENT_ID` and `IAS_TEST_API_CLIENT_SECRET` must be non-empty but are not checked; and `E2E_APPROVAL_SOURCE=api` moves every channel onto the API. A send-video journey routed to the API is decided by the fake, and so is the runner's teardown decline of a request it left undecided. The runner's route table (`e2e/src/support/approval-routes.ts`) keeps the send-video channel on the ID Check portal unless `E2E_APPROVAL_SOURCE=api` is set. Cardless (non-BCSC) journeys are always routed to the ID Check portal, so they still need it.

The contract is e2e's own copy, `e2e/src/api/ias-test-api.yaml`. The specs validate the fake's requests and responses against it, so a change there that the fake doesn't follow fails `yarn test:e2e`.

## Tests

| Command               | What it runs                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `yarn typecheck`      | `tsc --noEmit`                                                                                                          |
| `yarn lint`           | ESLint, type-checked                                                                                                    |
| `yarn format`         | Prettier check (`yarn format:fix` writes)                                                                               |
| `yarn build`          | Empty `dist/`, compile with `tsc -p tsconfig.build.json` and copy the page's fonts and logo (`yarn start:prod` runs it) |
| `yarn test`           | Unit specs, co-located `src/**/*.spec.ts`                                                                               |
| `yarn test:e2e`       | e2e specs, one `test/<module>.e2e-spec.ts` per module                                                                   |
| `yarn drift:generate` | Regenerate the drift guard's app schemas ([Drift guard](#drift-guard))                                                  |
| `yarn drift:check`    | Fail if those schemas are stale                                                                                         |
| `yarn check`          | Typecheck, lint, format, drift check and both test suites                                                               |
| `yarn style:generate` | Recompile the control page's Tailwind style ([Web page](#web-page))                                                     |

e2e specs boot the whole app with `createTestApp()` from `test/support/app.ts`, which listens on a random loopback port; a unit spec that listens uses `app.listen(0, '127.0.0.1')`. Lint rejects any other `listen` or `init`, because an unbound app can be answered by another process on macOS.

CI (`.github/workflows/ias-fake.yml`) runs the checks above when the fake, or something it shares with the app or e2e, changes. Its Docker job builds the image, starts it, and checks health, the commit SHA in `/__fake/version`, the non-root user, a restart reset, a clean stop and `docker compose up`.

### Shared with e2e

- **Test users:** the seed personas (`src/common/store/identity.store.ts`) must match `TestUsers` in `e2e/src/constants.ts`; `identity.store.spec.ts` checks it.
- **Test API contract:** `e2e/src/api/ias-test-api.yaml`, as above.
- **Lint:** `e2e/eslint-type-aware.mjs` and the repo's `eslint-sonar.mjs`. The fake adds its own rules, such as controllers never importing a store.

### Crypto test vector

`test/crypto/nimbus-jwe.ts` holds a JWE built by Nimbus 9.37.3, the version the Android app pins, encrypted to `DEVICE_KEY_A` as `kid` `rsa1`. `src/app/crypto/services/jwe.spec.ts` opens it, which checks the test helpers against the library the app uses.

### Drift guard

`test/drift.e2e-spec.ts` drives every app-facing route as the app does and checks each response against the app's own response type, so the fake cannot drift from what the app parses. It runs in `yarn test:e2e`, so a mismatch fails the CI `quality` check.

- **What it checks.** JSON bodies, and the decoded payloads of the registration, access and refresh tokens, the id_token and the userinfo JWE. It checks the fields the app declares: an extra field passes, a missing one or a wrong type fails.
- **Where the types come from.** `test/drift/app-schemas.json` is JSON Schema generated from the app's TypeScript types and committed, with a digest, so a hand edit fails the spec and `yarn drift:check` fails when the app's types have moved on. A payload with no named app type (the discovery document, the email verification response, the token claims the app reads) is checked against the short field lists in `test/drift/field-lists.ts`.
- **Where the app's type differs from the response.** The fake sends what the app receives. Each such field is listed in `test/drift/overrides.ts` and applied when validating, so the generated file stays pure generator output.
- **Deliberate faults.** A response a scenario faulted is exempt. The guard reads the request-log entry for the call first, and skips a response whose entry carries a scenario id.

To regenerate after the app changes:

```sh
yarn drift:generate
```

Commit `test/drift/app-schemas.json`. The generator reads the app's source in this checkout; the app need not be installed. It cannot see changes to the app's call sites, so after regenerating:

1. Re-trace `test/drift/field-lists.ts`, the route-to-type mapping in `test/drift/routes.ts` and the empty-body reasons against the app.
2. Set `TRACED_AT` in `field-lists.ts` to the new `schemasSha256`. The spec fails until they are equal.

When the guard fails:

- The fake drifted from a type the app still has: fix the fake.
- The app's type changed: regenerate.
- The app's type disagrees with what the fake sends: add an override with the reason.

A change that adds an app-facing handler tags it with `@RouteName`, adds its entry in `test/drift/routes.ts` and a step to `PERSONA_STEPS` (or an entry to `ANONYMOUS`) in `test/drift/journey.ts`, which also drives what the spec expects to observe; the completeness check names a handler that is missing. Control API and Test API routes need neither.
