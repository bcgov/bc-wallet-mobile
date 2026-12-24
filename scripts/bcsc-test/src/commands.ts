import { ACCOUNT_JSON_FIELDS, create } from './account.ts'
import { updateAddress } from './address.ts'
import { logout, switchClient, token } from './auth.ts'
import { cancel, renew, RENEW_JSON_FIELDS, suspend, unsuspend } from './card.ts'
import { login } from './login.ts'
import { setExpiry, setStatus } from './mobile-app.ts'
import type { ArgSpec, FlagSpec, GroupSpec } from './spec.ts'
import { status, STATUS_JSON_FIELDS } from './status.ts'
import { approve, decline } from './verification.ts'

const usercode: ArgSpec = {
  name: 'usercode',
  description: 'The device usercode shown in the app, e.g. NCNF-ZNTB. Case, spaces and hyphens are ignored.',
}

const hostname: FlagSpec = {
  name: 'hostname',
  short: 'h',
  value: 'string',
  description: 'The IAS host to use (default: $BCSC_TEST_HOST, the only saved host, then iddev.gov.bc.ca)',
}

const user: FlagSpec = { name: 'user', short: 'u', value: 'string', description: 'The client ID to act on' }
const dryRun: FlagSpec = { name: 'dry-run', description: 'Print the request without sending it' }
const yes: FlagSpec = { name: 'yes', short: 'y', description: 'Skip the confirmation prompt' }
const json: FlagSpec = { name: 'json', value: 'fields', description: 'Output JSON with the specified fields' }
const jq: FlagSpec = { name: 'jq', value: 'expression', description: 'Filter JSON output using a jq expression' }

export const groups: GroupSpec[] = [
  {
    name: 'auth',
    summary: 'Authenticate bcsc-test with the IAS test API',
    description: `Authenticate bcsc-test with the IAS test API.

A host is an IAS environment and an account is a client ID. Credentials are kept
in the OS keychain, a 1Password reference or an environment variable; the config
file never holds the secret.

Tokens come from https://<host>/oauth2/token using a client credentials grant
with HTTP Basic client authentication (client_secret_basic). IAS has not yet
confirmed that client authentication method for the test clients. A token lasts
about an hour; bcsc-test caches it and refreshes it when it is close to expiring.`,
    commands: [
      {
        name: 'login',
        summary: 'Log in to an IAS host with a client credential',
        description: `Log in to an IAS host with a client credential.

The credential is CLIENT_ID:CLIENT_SECRET, as with curl -u. On a terminal you are
prompted for the client ID and then the secret; otherwise pass the credential on
standard input with --with-secret. It is checked by fetching a token, and only
then is the host saved.

The secret stays where --secret-source says: the OS keychain (default, macOS
only), a 1Password reference read with \`op read\`, or an environment variable.
For op and env, the value may be CLIENT_ID:CLIENT_SECRET; a bare secret asks for
the client ID on a terminal. A value containing a colon is always read as
CLIENT_ID:CLIENT_SECRET. Clients that use private_key_jwt are not supported yet.`,
        args: [],
        flags: [
          hostname,
          {
            name: 'secret-source',
            value: 'string',
            description: 'Where the secret lives: {keychain|op|env} (default "keychain")',
          },
          { name: 'secret-ref', value: 'string', description: 'The 1Password reference, for --secret-source op' },
          { name: 'secret-env', value: 'string', description: 'The variable name, for --secret-source env' },
          {
            name: 'key-file',
            value: 'string',
            description: 'A private key for private_key_jwt clients (not supported yet; exits with an explanation)',
          },
          { name: 'with-secret', description: 'Read CLIENT_ID:CLIENT_SECRET from standard input' },
        ],
        handler: login,
        examples: [
          { comment: 'Log in interactively and keep the secret in the OS keychain', command: 'bcsc-test auth login' },
          {
            comment: 'Read the credential from standard input',
            command: 'echo "$CLIENT_ID:$CLIENT_SECRET" | bcsc-test auth login --with-secret',
          },
          {
            comment: 'Read CLIENT_ID:CLIENT_SECRET from 1Password each time a token is needed',
            command: 'bcsc-test auth login --secret-source op --secret-ref "op://Private/BCSC test client/credential"',
          },
          {
            comment: 'Read CLIENT_ID:CLIENT_SECRET from an environment variable',
            command: 'bcsc-test auth login --secret-source env --secret-env BCSC_TEST_CLIENT',
          },
        ],
      },
      {
        name: 'status',
        summary: 'Display the client, scopes and token expiry for each host',
        description: `Display the client, scopes and token expiry for each known host.

Fetches a token for each host's active client and reports the granted scopes, any
missing scopes, and when the token expires. Other clients are listed without a
check. Run this first when a command fails with an authentication error.`,
        args: [],
        flags: [hostname, json, jq],
        jsonFields: STATUS_JSON_FIELDS,
        handler: status,
        examples: [
          { comment: 'Check every known host', command: 'bcsc-test auth status' },
          { comment: 'Check dev only', command: 'bcsc-test auth status --hostname iddev.gov.bc.ca' },
          {
            comment: 'List the missing scopes of every client',
            command: "bcsc-test auth status --json hosts --jq '.hosts[][].missingScopes'",
          },
        ],
      },
      {
        name: 'token',
        summary: 'Print the bearer token bcsc-test uses for a host',
        description: `Print the bearer token bcsc-test uses for a host.

Useful for raw curl calls. The token carries the scopes the client was granted
and lasts about an hour. BCSC_TEST_TOKEN, when set, is printed as is.`,
        args: [],
        flags: [hostname],
        handler: token,
        examples: [
          {
            comment: 'Call the API with curl',
            command: 'curl -H "Authorization: Bearer $(bcsc-test auth token)" https://iddev.gov.bc.ca/test/idv/v1/...',
          },
        ],
      },
      {
        name: 'switch',
        summary: 'Switch the active client for a host',
        description: `Switch the active client for a host.

With two clients saved, switches to the other one. Otherwise name the client
with --user.`,
        args: [],
        flags: [hostname, user],
        handler: switchClient,
        examples: [
          { comment: 'Switch to another client on dev', command: 'bcsc-test auth switch --user my.other.client' },
        ],
      },
      {
        name: 'logout',
        summary: 'Remove a client from a host',
        description: `Remove a client from a host.

Deletes the saved client, its cached token and its keychain entry. A 1Password
item or environment variable is left alone. Without --user, removes the only
client; with several, name one.`,
        args: [],
        flags: [hostname, user],
        handler: logout,
        examples: [
          { comment: 'Log out of dev', command: 'bcsc-test auth logout --hostname iddev.gov.bc.ca' },
          { comment: 'Remove one of several clients', command: 'bcsc-test auth logout --user my.client' },
        ],
      },
    ],
  },
  {
    name: 'verification',
    summary: 'Approve or decline pending verification requests',
    description: `Approve or decline pending verification requests.

Needs the test-idv-verify scope. Only the counter channel is implemented on the
server; live-video and send-video are rejected without writing anything.`,
    commands: [
      {
        name: 'approve',
        summary: 'Approve a pending verification request',
        description: `Approve a pending verification request.

The approval is recorded as a counter visit: the registration type becomes
Counter, whatever channel the device used. Bear this in mind when testing logic
that branches on registration type or reads usage history.

Succeeds only when the usercode belongs to an unexpired registration that is
waiting for a decision. Asks for confirmation before writing.`,
        args: [usercode],
        flags: [
          {
            name: 'channel',
            value: 'string',
            description: 'The verification channel: {counter|live-video|send-video} (default "counter")',
          },
          hostname,
          yes,
          dryRun,
        ],
        handler: approve,
        examples: [
          { comment: 'Approve a device', command: 'bcsc-test verification approve NCNF-ZNTB' },
          {
            comment: 'Approve without the confirmation prompt, using a token from the environment',
            command: 'BCSC_TEST_TOKEN="$TOKEN" bcsc-test verification approve NCNF-ZNTB --yes',
          },
          {
            comment: 'Show the request without sending it',
            command: 'bcsc-test verification approve NCNF-ZNTB --dry-run',
          },
        ],
      },
      {
        name: 'decline',
        summary: 'Decline a pending verification request',
        description: `Decline a pending verification request.

Both the user message and the internal comment are required.
Succeeds only when the usercode belongs to an unexpired registration that is
waiting for a decision.`,
        args: [usercode],
        flags: [
          {
            name: 'user-message',
            value: 'string',
            description: 'The message for the user, up to 500 characters (required)',
          },
          {
            name: 'internal-comment',
            value: 'string',
            description: 'An internal comment on the decision, up to 500 characters (required)',
          },
          hostname,
          dryRun,
        ],
        handler: decline,
        examples: [
          {
            comment: 'Decline a device',
            command:
              'bcsc-test verification decline NCNF-ZNTB --user-message "Photo is blurry" --internal-comment "Test decline"',
          },
          {
            comment: 'Show the request without sending it',
            command:
              'bcsc-test verification decline NCNF-ZNTB --user-message "Photo is blurry" --internal-comment "Test decline" --dry-run',
          },
        ],
      },
    ],
  },
  {
    name: 'mobile-app',
    summary: 'Change the expiry or status of a mobile app registration',
    description: `Change the expiry or status of a mobile app registration.

Needs the test-idv-accounts scope.`,
    commands: [
      {
        name: 'set-expiry',
        summary: 'Set when a mobile app registration expires',
        description: `Set when a mobile app registration expires.

The date is ISO-8601 with whole seconds and a UTC offset (Z is accepted), and is
checked before anything is sent. Past dates are allowed and are how you force the
expired state: any date at or before the IAS server's current time marks the
mobile app Expired, and nothing in the test API reverses that. A future date only
moves the expiry, until that date is reached.

IAS accepts an expiry only while the mobile app is Activated, so a usercode that
is unknown, not yet verified, already expired or suspended is rejected.`,
        args: [
          usercode,
          { name: 'iso-date', description: 'The new expiry, with a UTC offset, e.g. 2099-12-01T00:00:00-08:00' },
        ],
        flags: [hostname, dryRun],
        handler: setExpiry,
        examples: [
          {
            comment: 'Extend a registration',
            command: 'bcsc-test mobile-app set-expiry NCNF-ZNTB 2099-12-01T00:00:00-08:00',
          },
          {
            comment: 'Force the expired state with a past date (cannot be undone)',
            command: 'bcsc-test mobile-app set-expiry NCNF-ZNTB 2026-11-01T00:00:00-08:00',
          },
          {
            comment: 'Print the request without sending it',
            command: 'bcsc-test mobile-app set-expiry NCNF-ZNTB 2099-12-01T00:00:00-08:00 --dry-run',
          },
        ],
      },
      {
        name: 'set-status',
        summary: 'Suspend or unsuspend a mobile app registration',
        description: `Suspend or unsuspend a mobile app registration.

IAS picks the new status; you do not send one. An Activated mobile app becomes
Suspended and a Suspended one becomes Activated, so running the command again
reverses it. Any other status, such as not yet verified, Expired or Deactivated,
is rejected. IAS returns nothing on success, so check the device to see which
way it went.

A Suspended mobile app keeps its device key and expiry. A fresh quick login is
refused, and the app shows its Problem with Account message the next time it
requests a person credential. Card tap with a newly generated pairing code shows
"There is a problem with your account" while the registration is unexpired; an
expired registration shows the expired message instead. No push notification is
sent, so the app learns of the change only when it next calls IAS. An already
open digital card or an earlier pairing code is not a reliable check. set-expiry
is rejected until the mobile app is Activated again.

--reason is a ticket reference of 1 to 25 letters or digits, with no spaces or
punctuation. IAS stores it in the status comment; it does not choose the status.`,
        args: [usercode],
        flags: [
          {
            name: 'reason',
            value: 'string',
            description: 'A ticket reference stored with the change: 1 to 25 letters or digits (required)',
          },
          hostname,
          dryRun,
        ],
        handler: setStatus,
        examples: [
          {
            comment: 'Suspend an Activated mobile app, or unsuspend a Suspended one',
            command: 'bcsc-test mobile-app set-status NCNF-ZNTB --reason E2E1',
          },
          {
            comment: 'Print the request without sending it',
            command: 'bcsc-test mobile-app set-status NCNF-ZNTB --reason E2E1 --dry-run',
          },
        ],
      },
    ],
  },
  {
    name: 'card',
    summary: 'Suspend, unsuspend, cancel or renew a card',
    description: `Suspend, unsuspend, cancel or renew the card behind a device.

The usercode is the one the app showed at registration. A change applies to the
card currently in effect for that registration. Suspend, unsuspend and cancel
do not change the mobile app registration; use mobile-app set-status for that.

Needs the test-idv-accounts scope.`,
    commands: [
      {
        name: 'suspend',
        summary: 'Suspend a card',
        description: `Suspend the card behind a device.

An Activated card becomes Suspended. IAS rejects the change for a card in any
other state. Use card unsuspend to reverse it.`,
        args: [usercode],
        flags: [hostname, dryRun],
        handler: suspend,
        examples: [
          { comment: 'Suspend a card', command: 'bcsc-test card suspend NCNF-ZNTB' },
          { comment: 'Print the request without sending it', command: 'bcsc-test card suspend NCNF-ZNTB --dry-run' },
        ],
      },
      {
        name: 'unsuspend',
        summary: 'Lift a card suspension',
        description: `Lift the suspension on the card behind a device.

A Suspended card becomes Activated. IAS rejects the change for a card in any
other state, including a card that was cancelled.`,
        args: [usercode],
        flags: [hostname, dryRun],
        handler: unsuspend,
        examples: [
          { comment: 'Unsuspend a card', command: 'bcsc-test card unsuspend NCNF-ZNTB' },
          {
            comment: 'Print the request without sending it',
            command: 'bcsc-test card unsuspend NCNF-ZNTB --dry-run',
          },
        ],
      },
      {
        name: 'cancel',
        summary: 'Cancel a card',
        description: `Cancel the card behind a device.

An Activated or Suspended card becomes Deactivated. Card unsuspend cannot reverse
a cancel: IAS rejects every status change on a Deactivated card, so use a
disposable usercode. Card renew can issue a new card for the registration, with a
new CSN, as long as the cancelled card has not reached its expiry date.

Asks for confirmation before sending. --yes skips the prompt, and is required
when there is no terminal to answer it.`,
        args: [usercode],
        flags: [hostname, yes, dryRun],
        handler: cancel,
        examples: [
          { comment: 'Cancel a card, after a confirmation prompt', command: 'bcsc-test card cancel NCNF-ZNTB' },
          { comment: 'Cancel without the prompt, for scripts', command: 'bcsc-test card cancel NCNF-ZNTB --yes' },
          { comment: 'Print the request without sending it', command: 'bcsc-test card cancel NCNF-ZNTB --dry-run' },
        ],
      },
      {
        name: 'renew',
        summary: 'Renew or replace a card',
        description: `Renew or replace the card behind a device.

IAS retires the card currently in effect and issues a new one with a new CSN. The
expiry date decides which. For an Activated card, its current expiry date replaces
it and a date later than both today and the current expiry renews it. For a
Deactivated (cancelled) card, either of those dates is accepted only while the
card has not reached its expiry date, and IAS reports it as a renew. IAS rejects
any other date, including an earlier one, and rejects a Suspended card.

The test API never reports a card's expiry. A card made by account create expires
five years after the server's date on the day it was created, and after a renew it
is the date you passed. Passing that date again is expected to replace the card;
only a run against a live IAS confirms it.

IAS may also retire other cards and update mobile app registrations for the same
person; what the device shows has not been verified.

Each run issues another card, so it asks for confirmation. --yes skips the prompt,
and is required when there is no terminal to answer it.`,
        args: [usercode],
        flags: [
          {
            name: 'expiry',
            value: 'date',
            description:
              "The new card's expiry as YYYY-MM-DD. Activated card: the current expiry replaces, a later date renews. Deactivated card: either, while it has not reached its expiry (required)",
          },
          hostname,
          yes,
          dryRun,
          json,
        ],
        jsonFields: RENEW_JSON_FIELDS,
        handler: renew,
        examples: [
          {
            comment: 'Renew: a date later than the current expiry',
            command: 'bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01',
          },
          {
            comment: "Replace: the card's current expiry, here the date the renew above set",
            command: 'bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01',
          },
          {
            comment: 'Renew without the prompt and print the new CSN as JSON',
            command: 'bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01 --yes --json csn',
          },
          {
            comment: 'Print the request without sending it',
            command: 'bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01 --dry-run',
          },
        ],
      },
    ],
  },
  {
    name: 'account',
    summary: 'Create test accounts',
    description: `Create test accounts.

Needs the test-idv-accounts scope.`,
    commands: [
      {
        name: 'create',
        summary: 'Create a test account',
        description: `Create a test account and print its CSN, birth date and transaction ID.

Only the card type is sent. Every other identity attribute (name, gender,
address, and a birth date aged 16 to 80) is generated at random by IAS when
omitted. The CSN and birth date it prints are what you enter in the app.

IAS creates BC Services Card types only, so NA is not accepted.`,
        args: [],
        flags: [
          {
            name: 'card-type',
            value: 'string',
            description: 'The card type: {COMBO|STANDALONE|NONPHOTO} (required)',
          },
          hostname,
          dryRun,
          json,
          jq,
        ],
        handler: create,
        jsonFields: ACCOUNT_JSON_FIELDS,
        examples: [
          { comment: 'Create a combo card account', command: 'bcsc-test account create --card-type COMBO' },
          { comment: 'Print only the CSN', command: 'bcsc-test account create --card-type COMBO --json csn --jq .csn' },
          {
            comment: 'Print the request without sending it',
            command: 'bcsc-test account create --card-type COMBO --dry-run',
          },
        ],
      },
    ],
  },
  {
    name: 'address',
    summary: 'Update the address on a card',
    description: `Update the address on a card.

Needs the test-idv-accounts scope. Keyed by CSN, not usercode.`,
    commands: [
      {
        name: 'update',
        summary: 'Update the address on a card',
        description: `Update the address on a card.

Takes a CSN, not a usercode. After a renew or replace, use the new CSN.

IAS reads the city and province from the address lines, not from --city and
--province, and holds the update for repair when they differ. --city and
--province are uppercased and also sent as the second address line, so they match
what the address parses to. Put only the street in --line1. Nothing is checked
before sending. An address IAS cannot parse, such as an unknown two-letter
province or a bad postal code, is accepted with a 200 and sent to address repair.
Values longer than IAS stores may be rejected outright.

A 200 means IAS accepted the update, not that it is applied: IAS applies it after
responding. It changes the account address, not the address printed on the card.
The update can later end Processed, Not Applied, On Hold or Error. It ends Not
Applied for an unchanged address, or for a non-BC address on a photo or combo
card; only a non-photo card accepts an address outside BC.

A 400 means the CSN is not a card in effect, or the card lacks an ICBC client ID,
PHN, issue date or known card type. Needs the test-idv-accounts scope.`,
        args: [
          {
            name: 'csn',
            description: 'The card serial number of a test card. This is a CSN, not a usercode.',
          },
        ],
        flags: [
          { name: 'line1', value: 'string', description: 'The street line, e.g. 1 MAIN ST (required)' },
          { name: 'city', value: 'string', description: 'The city, sent uppercase (required)' },
          { name: 'province', value: 'string', description: 'The province code, e.g. BC, sent uppercase (required)' },
          {
            name: 'postal-code',
            value: 'string',
            description: 'The postal code, e.g. V8W1A1, sent uppercase (required)',
          },
          hostname,
          dryRun,
        ],
        handler: updateAddress,
        examples: [
          {
            comment: 'Move a card to Victoria',
            command:
              'bcsc-test address update "$CSN" --line1 "1 MAIN ST" --city Victoria --province BC --postal-code V8W1A1',
          },
          {
            comment: 'Print the request without sending it',
            command:
              'bcsc-test address update "$CSN" --line1 "1 MAIN ST" --city Victoria --province BC --postal-code V8W1A1 --dry-run',
          },
        ],
      },
    ],
  },
]
