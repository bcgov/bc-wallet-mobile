# bcsc-test

A command-line tool for driving BCSC test devices through the IAS mobile E2E test API. It follows the `gh` style: `bcsc-test <command> <subcommand> [flags]`.

It needs Node 24 and has no dependencies. It runs the TypeScript sources directly.

## Install

```sh
scripts/bcsc-test/install.sh
```

This copies the sources to `~/.local/share/bcsc-test` and puts a `bcsc-test` wrapper in `~/bin`, so the command keeps working when you switch branches. Run it again to pick up changes.

To run it from the checkout without installing, use `node scripts/bcsc-test/src/main.ts`.

## Log in

You need a client credential for the test API. Dev is the default host.

```sh
bcsc-test auth login                   # prompts for the client ID and secret, and keeps the secret in the macOS keychain
bcsc-test auth login --secret-source op --secret-ref "op://<vault>/<item>/credential"
echo "$CLIENT_ID:$CLIENT_SECRET" | bcsc-test auth login --with-secret
bcsc-test auth status                  # client, scopes and token expiry for each host
```

The client secret is never written to a file. Tokens are cached until they expire and refresh automatically. Setting `BCSC_TEST_TOKEN` overrides the stored login, and setting `BCSC_TEST_HOST` picks the host. For more, see `bcsc-test help environment`.

## Verify a device

Use the usercode the app shows while it waits for verification.

```sh
bcsc-test verification approve NCNF-ZNTB
bcsc-test verification decline NCNF-ZNTB --user-message "Photo unclear" --internal-comment "Test decline"
bcsc-test verification approve NCNF-ZNTB --dry-run   # print the request without sending it
```

The server records an approval as a counter visit. Only the `counter` channel is implemented on the server.

## Set the mobile app expiry

The date needs whole seconds and a UTC offset (`Z` works too); a date without one is rejected before anything is sent.

```sh
bcsc-test mobile-app set-expiry NCNF-ZNTB 2099-12-01T00:00:00-08:00
bcsc-test mobile-app set-expiry NCNF-ZNTB 2026-11-01T00:00:00-08:00   # a date already past forces the expired state
bcsc-test mobile-app set-expiry NCNF-ZNTB 2099-12-01T00:00:00-08:00 --dry-run
```

IAS accepts an expiry only while the mobile app is Activated. A date at or before the IAS server's current time marks the mobile app Expired, and nothing in the test API reverses that, so use a disposable usercode.

## Suspend or unsuspend the mobile app

```sh
bcsc-test mobile-app set-status NCNF-ZNTB --reason E2E1
bcsc-test mobile-app set-status NCNF-ZNTB --reason E2E1 --dry-run
```

IAS decides the new status: an Activated mobile app becomes Suspended and a Suspended one becomes Activated, so running the command again reverses it. IAS reports nothing on success, so check the device to see which way it went. The reason is a ticket reference of 1 to 25 letters or digits, with no spaces or punctuation.

## Create a test account

```sh
bcsc-test account create --card-type COMBO
bcsc-test account create --card-type COMBO --json csn --jq .csn
bcsc-test account create --card-type COMBO --dry-run
```

`--card-type` is `COMBO`, `STANDALONE` or `NONPHOTO`. IAS generates every other identity attribute at random, and the command prints the CSN, birth date and transaction ID. Running it again creates another account, and there is no way to delete one. `--jq` needs the `jq` binary; if it fails after the account was created, the command prints the selected `--json` fields without the filter, so pick `csn` there if you need it.

## Suspend, unsuspend or cancel a card

```sh
bcsc-test card suspend NCNF-ZNTB
bcsc-test card unsuspend NCNF-ZNTB
bcsc-test card cancel NCNF-ZNTB          # asks first
bcsc-test card cancel NCNF-ZNTB --yes    # skips the prompt
bcsc-test card suspend NCNF-ZNTB --dry-run
```

Suspend and unsuspend reverse each other. Cancel deactivates the card and unsuspend cannot bring it back, so use a disposable usercode. `card renew` can issue a new card for a cancelled one that has not reached its expiry date.

## Renew or replace a card

```sh
bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01           # a date later than the current expiry renews; asks first
bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01           # the same date again is expected to replace
bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01 --yes     # skips the prompt
bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01 --yes --json csn
bcsc-test card renew NCNF-ZNTB --expiry 2036-12-01 --dry-run
```

For an Activated card, the current expiry date replaces it and a date later than both today and the current expiry renews it. For a Deactivated card, either of those dates is accepted only while the card has not reached its expiry date, and IAS reports it as a renew. IAS rejects any other date and a Suspended card. The test API never reports a card's expiry: a card made by `account create` expires five years after the server's date on the day it was created, and after a renew it is the date you passed.

Every run retires the current card and issues a new one with a new CSN, so the command asks first, and `--yes` is required without a terminal. The response is the only copy of the new CSN, so use `--json csn` in scripts. IAS may also retire other cards and update mobile app registrations for the same person; what the device shows has not been verified.

## Update a card address

```sh
bcsc-test address update "$CSN" --line1 "1 MAIN ST" --city Victoria --province BC --postal-code V8W1A1
bcsc-test address update "$CSN" --line1 "1 MAIN ST" --city Victoria --province BC --postal-code V8W1A1 --dry-run
```

This command takes the CSN of a test card, not a usercode. IAS answers before it applies the update, so a success message means the update was accepted; check the account to confirm the new address.

## Help

Every command has examples under `--help`. Commands marked `not implemented` are placeholders for later work.

## Develop

```sh
cd scripts/bcsc-test
node --test 'src/**/*.test.ts'
../../node_modules/.bin/tsc -p .
```
