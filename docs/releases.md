# Releases

Nothing ships on its own. Merging code produces build artifacts and stops there.
A build reaches people only when someone runs the **Publish** workflow, and
each ring past the team only when that ring's approvers say so.

For what CI runs and when, see [ci-cd.md](ci-cd.md).

## Rings

A ring is an audience. Each one is wider than the last.

| Ring | Who gets the build | Who approves it |
|---|---|---|
| `ring-0` | The team | Nobody, it always publishes |
| `ring-1` | QA testers | `bcsc-approvers-ring-1` |
| `ring-2` | UAT testers | `bcsc-approvers-ring-2` |
| `ring-3` | Early adopters | `bcsc-approvers-ring-3-plus` |
| `ring-4` | Everyone | `bcsc-approvers-ring-3-plus` |

Every publish heads for ring-4. The team gets the build straight away, and
each ring after that has its own gate, in order; its testers get the build as
soon as that gate passes. To stop short, reject the next ring's gate: the run
stops there, and every ring below already has it. A rejected gate marks the
run as failed, even though the rings before it published fine.

BC Wallet is the exception. It is being retired after v4.1, so it publishes to
the team and is left out of the wider rings rather than failing on groups that
were never created. The **Resolve build** log says so when it applies.

### Only ring-0 uploads

Ring-0 puts the build in the stores. Higher rings only widen who can see it,
because Apple and Google both reject a repeated upload. Every step checks
first, so publishing is safe to repeat: taking a ring-0 build up to ring-2 a
week later skips what is already done.

One asymmetry on Google Play. A re-publish never touches the internal track, so
a newer build there is left alone. Widening does replace whatever the target
ring track held, which is deliberate: widening is an explicit decision, so it
is the one case where a build can knock another off a track.

## Who approves

QA and UAT are separate rings with separate gates. ring-1 goes to QA testers,
ring-2 to UAT testers, and each has its own approval even though the same
people sit on both teams today. Every publish stops at all four gates in
turn, and the same team approves the last two.

A run with nothing to widen asks for no approvals at all. Picking `targets`
that no artifact in the build can reach, such as `google-store` on an
iOS-only build, publishes nothing, skips every gate and creates no release
tag.

| Team | Approves | Who is on it |
|---|---|---|
| `bcsc-approvers-ring-1` | ring-1 | The QA team, the PO and the dev team |
| `bcsc-approvers-ring-2` | ring-2 | The UAT team, the PO and the dev team |
| `bcsc-approvers-ring-3-plus` | ring-3 and ring-4 | The PO and the dev team |

Approving is separate from receiving: being on an approver team does not put
you in that ring's tester group, and vice versa.

Anyone in the team can approve, and membership is managed in the team, so
nothing here changes when someone joins or leaves. Starting a publish does not
stop you from approving it, so one approver can take a build all the way out
on their own.

The comment you leave when approving ring-1 or ring-2 is required. It becomes
the build's TestFlight **What to Test**, in both English (U.S.) and English
(Canada), and the release notes on that ring's Google Play track, under a
`Release <version>-<build>` line, so write it for the testers. Keep it to 450
characters, which leaves room for that line inside Play's 500 limit. Approving
without one fails that ring's gate; re-run the failed job and approve again
with a comment.

ring-3 and ring-4 may reach the public, so they get only the
`Release <version>-<build>` line and their approvals need no comment. On
TestFlight that replaces the ring-1 and ring-2 text for every group, because
it keeps one What to Test per build, not per group; Play keeps each track's
notes separately.

## Publishing

Go to **Actions → Publish → Run workflow**. Anyone with write access can start
one; each ring past ring-0 waits for that ring's approvers.

| Input | What it takes |
|---|---|
| `version` | The BCSC version of the build, e.g. `4.3.0`: `APP_VERSION` in `variants/bcsc-prod/variant.env` at the build's commit |
| `build_number` | The run number of the Native Build & Test run to publish, without the `#`, e.g. `10605` |
| `targets` | `all` for every store, or one store to retry it after a failure |

The run is named for them, e.g. `Publish 4.3.0 build 10605 from main`, so a
publish is easy to find in the Actions list. Publish checks the version against
the build before it uploads anything, and stops if they differ.

The build is usually the newest green Native Build & Test run on the branch
picked under **Use workflow from**. BC Wallet uploads under its own version,
which the run name doesn't show.

Publish never builds. It uploads the artifacts an earlier CI run produced, so
what a tester installs is exactly what CI made.

### Where a build goes

| | ring-0 (the team) | ring-1 to ring-4 |
|---|---|---|
| App Store Connect | Uploaded | |
| TestFlight | Internal testing, automatic | External testing, that ring's group |
| Google Play | Internal testing | Closed testing, that ring's track |
| Firebase | The `ring-0` group | That ring's group |

`ring-0` with a hyphen is how the rings are named in Publish and its
approvals. Each service spells its own groups differently, and Publish sends
each the form it expects:

| Service | Matches on | Spelling |
|---|---|---|
| TestFlight | Group display name | `ring 1` |
| Google Play | Track name | `ring 1` |
| Firebase | Group alias, which cannot contain a space | `ring-1` |

Two things that surprise people. TestFlight's ring-0 needs nothing from
Publish: Apple gives internal testers every build automatically and refuses to
assign one, so that group exists for the people in it. And approving a ring
does not always reach iOS testers at once. Publish submits each build for
Apple's Beta App Review the first time it reaches an external ring. The first
build of each version gets a full review, usually about a day; later builds of
the same version are usually approved within minutes. Play and Firebase have
no such wait.

### Which branch

Publish only runs from `main` or a `release/*` branch, and stops with a reason
anywhere else. It is a guard against shipping a feature branch by accident; the
version comes from the variant files, not the branch name.

### One publish at a time

Publishes queue in the order they started rather than running together, so more
than one can be waiting. A run waiting at any of its gates holds the queue, and
every publish has four, so approve or reject promptly. A run that is meant to
stop at UAT still waits at the ring-3 gate until someone rejects it. A run with
the wrong version or build only fails once it reaches the front, so check a
queued run's name, and cancel it and start again if it's wrong.

## Version numbers

Neither number is chosen at publish time. Publish asks for both to name the
run, and checks them against the build rather than applying them.

**The version** (e.g. `4.1.0`) lives in `variants/<name>/variant.env`. Publish
reads it from the commit that produced the build, so an older build keeps the
version it was built with.

**The build number** is the CI run number. It always goes up, so there is
nothing to coordinate.

## Tagging

Once a build reaches ring-0 — uploaded to App Store Connect, Google Play and
Firebase — Publish tags the commit it came from: `bcsc-v<version>-<build
number>` (e.g. `bcsc-v4.1.0-482`). The version always comes from
`variants/bcsc-prod/variant.env`, regardless of which variants actually
published, so the tag reads the same way no matter what was in `targets`.

The tag lands on the commit that produced the published build, which is not
always the branch tip — publishing an older `build_number` tags that older
commit. It marks what was actually shipped, not just what merged.

Tagging runs right after the ring-0 uploads and does not wait on any approval
or widening, since a build only reaches ring-0 once. It goes ahead as long as no
ring-0 upload failed, so a run limited to one store via `targets` still gets
tagged, and a retry after a partial failure re-runs it safely: the tag is left
alone if it's already there.

## Release notes

Tagging a build also starts **Release Notes** twice, as two separate runs:

| Report | Range | Answers |
|---|---|---|
| This build | The previous `bcsc-v*` tag of the same version | What changed in this build |
| This release | The last tag of the previous version | What changed since the version people have |

Each one posts a Discussion in the **Release notes** category, titled
`<tag> release notes (since <older tag>)`. The release-wide one also gets a
comment with a plain-language version of the report, drafted from the ticket
titles by the Copilot CLI (`SUMMARY_MODEL` and `COPILOT_CLI_VERSION` in
`release-notes.yml`, prompt in `scripts/release-notes/summary-prompt.md`) in
the format the store descriptions use. Treat it as a draft: it can only be as
accurate as the titles it was given, and it is the starting point for the
App Store and Play listing text, not the finished copy. The comment is skipped
and the report still posted if the draft does not arrive — that needs
**Allow use of Copilot CLI billed to the organization** to be on for bcgov,
and the run itself consumes the org's AI credits.

Only the run that creates a tag dispatches these, so a single-store retry does
not post the same reports twice. The first build of a version has no previous
build and the first version has no previous version, so those reports are
skipped with a notice. Reading the Sprint and Priority columns needs the
fine-grained PAT at `op://bcsc-mobile-app-cd/github-projects/credential`, which
bcgov expires every 90 days — a failed report is usually that.

You can also run **Release Notes** yourself from **Actions** for any two tags,
in either order, and turn the summary comment off with `summarize`.

## The GitHub release

The release object is still created by a person, and one thing rides on it:
publishing a full `bcsc-v*` release runs **Publish Release E2E Builds** on its
own, which attaches the shipped bcsc-dev binaries to the release as
`BCSC-v<version>.apk` / `.ipa` and copies them to Sauce storage for the weekly e2e
upgrade run (see `RELEASE.md`). So create the release when the version ships, as a full
release, on the Publish tag of the shipped build (`bcsc-v4.1.1-8677`). The run
resolves the build from that tag — or, for a tag without a build number, from
the newest Publish tag of the version — so a release created before the build
reached ring-0 fails with a reminder and is re-run afterwards.

A release wanted earlier, for an RC, is a pre-release: nothing runs for those.
Flipping a pre-release to a full release later fires a different event, so the
e2e builds are then published by hand.

## Branching a release

`main` is always the next version. When a version is ready to stabilise, cut a
release branch and let `main` move on:

- 4.1.0 ships, `main` becomes 4.2.0
- `release/v4.1.x` carries the shipping line and takes fixes

CI builds `release/*` branches the same way it builds `main`. Fixes that belong
in both places land on the release branch and are brought forward to `main`.

## Still done by hand

**Submitting to the App Store.** Ring-4 gets the build to App Store Connect and
out to every TestFlight ring. Publish handles TestFlight's Beta App Review, but
a person still submits the build for App Store review.

**Releasing on Google Play.** Ring-4 puts the build on its closed track. A
person promotes it to Production.

**Listing a shipped version for the e2e upgrade run.** The e2e builds publish
on their own when the release is published (above); the weekly upgrade run and
the monthly Refresh E2E Sauce Builds run that keeps the Sauce copies alive still
learn about a version from a line a person adds to `e2e/upgrade-sources.json`.
See `RELEASE.md`.

The store steps are on the list to automate. None of these blocks a release today.

## One-time setup

Rings are created by hand, per variant, and a missing group fails the run
rather than skipping that ring quietly.

- **Google Play**: closed tracks `ring 1` to `ring 4` (Test and release →
  Testing → Closed testing → Create track). Tracks cannot be created through
  the API. Use a Google Group for testers so membership changes need no Console
  edit.
- **App Store Connect**: `ring 0` as an internal group (up to 100 App Store
  Connect users, no Apple review, builds arrive automatically), `ring 1` to
  `ring 4` as external groups.
- **Firebase App Distribution**: aliases `ring-0` to `ring-4` in **both**
  projects. iOS and Android are separate projects, so a group added to one is
  invisible to the other, and the platform that has it succeeds while the other
  fails. The project number is in that platform's `google-services` document,
  and in `FIREBASE_APP_ID` in the publish log.

Check a Firebase group's alias after creating it. Firebase derives the alias
from the display name and will not reuse one that is taken, so a second group
called "ring 1" becomes `ring-1-1` and never receives a build.

The repository side is done: the `ring-1` to `ring-4` environments exist with
their approver teams. A new ring needs a reviewer on its environment straight
away, or it publishes with nobody signing off.

## When something goes wrong

Each store publishes separately, so one failing does not stop the others.
Start Publish again with the failed run's version and build, which its name
shows, and `targets` set to the store that failed. A re-run walks back
through every gate on the way, since a publish always starts from ring-0.

A destination that is skipped rather than failed had no artifact to publish.
The **Resolve build** step lists what it found. iOS and Android build
independently, so a run can hold one and not the other.
