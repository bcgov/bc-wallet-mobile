# CI/CD

Two things happen to your code. It gets **built and checked** automatically, and
it gets **published** only when a person asks for it.

Merging to `main` produces build artifacts and stops there. Nothing reaches
testers or the app stores on its own.

```mermaid
flowchart TD
    PR[Pull request] --> Q[Build, test, lint, E2E]
    Q --> M[Merge to main]
    M --> B[Native Build and Test]
    B --> A[(Artifacts: IPA, AAB, APK - kept 30 days)]

    H([Someone runs Publish]) --> R[Check the named build]
    A --> R
    R --> R0[ring-0 - the team, no approval]
    R0 --> G{Approve the next ring?}
    G -->|yes| W[That ring's testers get it] --> G
    G -->|no| S[Stops there]
```

## On a pull request

`main.yaml` builds iOS and Android for a fast subset of variants. The quality
workflows run unit tests, linting, type checks and coverage, and E2E tests run
on SauceLabs. Nothing is published from a PR.

Only some of these are required to merge. The branch ruleset is the source of
truth for which.

## On merge to main

The same build workflow runs, this time for **all** variants, and uploads the
IPA, AAB and APK for each one as workflow artifacts kept for 30 days.

That's the end of it. No store, no testers, no notifications.

## Publishing

Go to **Actions → Publish → Run workflow** and run it. Anyone with write
access can start one. Every publish heads for ring-4, and each ring past
ring-0 waits for that ring's approvers; rejecting a gate stops it there.
Publish runs from `main` or a `release/*` branch only.

Publish never builds. It uploads the artifacts an earlier run produced, so what
a tester installs is exactly what CI made.

Full details are in [releases.md](releases.md).

## Rings

A ring is an audience, and the same names are used on Firebase, TestFlight and
Google Play. `ring-0` is the team and always publishes; each ring after it is
wider and needs an approval. Publishing to a ring publishes every ring below it.

A build is uploaded once at ring-0. Later rings widen who can see that same
build rather than uploading it again, so publishing is safe to repeat.

QA (ring-1) and UAT (ring-2) are separate rings with separate gates. Approvals
come from three teams: `bcsc-approvers-ring-1` for QA, `bcsc-approvers-ring-2`
for UAT, and `bcsc-approvers-ring-3-plus` beyond that.

## Variants

Each build target, meaning BC Wallet and BC Services Card across its
environments, is a **variant** configured in `variants/<name>/variant.env`. That
file owns the app version, bundle IDs and signing references.

Publishing reads a variant's config from the commit that produced the build, so
an older build carries the version it was actually built with.

## Picking a build to publish

Publish asks for the version and the build number, and names the run for them
(`Publish 4.3.0 build 10605 from main`). The build number is the
`#number` of a Native Build & Test run on the branch. The version is the
`APP_VERSION` that run's commit has in `variants/bcsc-prod/variant.env`.

Before anything is uploaded, Publish checks that the version matches and that
the run both succeeded **and** still has its artifacts. A run can be green with
nothing to publish: if a push's last commit touches no build-relevant files, the
build jobs skip and the run still reports success.

iOS and Android build independently, so a run can hold artifacts for one
platform and not the other. Each destination runs only for the variants whose
artifact is there. Anything with nothing to upload is listed in the **Resolve
build** log and shows as a skipped job. A missing artifact for a variant that
was expected fails that job rather than passing quietly.

## The other workflows

| Workflow                         | What it does                                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `quality.yml`                    | Unit tests, lint, type check, coverage                                                                                                                                                                                         |
| `e2e.yml`                        | Reusable E2E suite, called by the build workflow                                                                                                                                                                               |
| `e2e-nightly.yml`                | Scheduled full E2E run                                                                                                                                                                                                         |
| `e2e-upgrade-weekly.yml`         | Scheduled weekly upgrade matrix: every shipped version in `e2e/upgrade-sources.json` → the current build, in every state                                                                                                       |
| `publish-release-e2e-builds.yml` | Attaches a shipped release's e2e builds to it and copies them to Sauce storage                                                                                                                                                 |
| `refresh-e2e-sauce-builds.yml`   | Monthly re-upload of every upgrade-source build from its release assets                                                                                                                                                        |
| `pr-hygiene.yml`                 | Checks a PR links an issue and fills the template; links issues named by closing keywords that GitHub left unlinked                                                                                                            |
| `lockfile-check.yml`             | Catches lockfile drift                                                                                                                                                                                                         |
| `scanner.yml`                    | Scans for known malicious packages                                                                                                                                                                                             |
| `update-ledgers.yml`             | Keeps Indy ledger config current                                                                                                                                                                                               |
| `maintenance.yml`                | Nightly housekeeping                                                                                                                                                                                                           |
| `release-notes.yml`              | Release notes Discussion from two tags, with a plain-language summary comment drafted by the Copilot CLI. Dispatched twice per release tag by Publish, which names each run for its version and build, and available on demand |

## Dependency install scripts

CI installs packages with their install scripts turned off
(`yarn install --immutable --mode=skip-build`), so a compromised dependency
can't run code on a build runner. Jobs that run Gradle, CocoaPods or Xcode then
run `yarn rebuild` with `YARN_ENABLE_SCRIPTS=false`. That runs only the
packages marked `"built": true` under `dependenciesMeta` in the root
`package.json`: the askar, anoncreds and indy-vdr native binary downloads.

A new dependency whose install script the native build needs goes on that
list. A workflow `yarn install` without `--mode=skip-build` fails the
SonarCloud quality gate.
