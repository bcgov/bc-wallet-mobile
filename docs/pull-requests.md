# Pull requests

Every PR needs a tracked link to an issue, or an explicit note that it has none.
A check enforces this on PRs marked ready for review.

## Link it

Put the issue number on the first line:

```
Closes #1234
```

Or link it from the **Development** panel on the right — same result. A bare
`#1234` further down in the description looks like a link but isn't one; it
never reaches the issue timeline or the board.

`Closes` does not close anything here. This repo has GitHub's auto-close setting
turned off, so the keyword is pure traceability — a merged PR leaves its issue
open awaiting verification, and a person closes it.

## No issue behind it?

That's normal. Omit the `Closes` line and add the **`status/no-issue`** label.

A `chore:` title does **not** exempt a PR. Only `build:`, `docs:`, and
`release:` do — those categories structurally can't have an issue.

## Stacked PRs

Each PR in the stack needs its own link.

- **Two or three PRs** — put the same `Closes #1234` on each. Nothing races to
  close the issue, and its timeline shows the whole stack.
- **Four or more** — split the work into sub-issues under a parent, and link one
  per PR.

Say which PR to merge first. Target the parent's branch; GitHub retargets the
child to `main` when the parent merges.

## Write it short

Follow `.github/pull_request_template.md`. A couple of hundred words for the
whole body, in language a PO or PM understands.

| Section | What goes in it |
|---|---|
| **What changed** | Enough to read the diff. Backstory lives in the issue. Screenshots and video here |
| **What should the reviewer focus on** | The part you're least sure about — or say there isn't one |
| **How to test** | How someone else checks it. "Covered by unit tests" counts |

Don't restate the issue's acceptance criteria or pad a section to look thorough.
"Copy change, quick skim is fine" is a complete answer.

## Before you mark it ready

We want more rigour before a PR leaves draft. Front-load the work: find the
problems yourself, while they're cheap to fix. By the time a reviewer opens it,
they should be struggling to find any material issues with the PR.

If you're still making changes, it isn't ready for review. Drafts are still
great for early feedback: tag someone and say what you want eyes on.

While it's in draft:

- **Open it early.** CI finds problems while they're small, and the team can
  see what's in flight. Copilot doesn't review drafts on its own: request it
  from **Reviewers** if you have access.
- **Run ideas by the team.** If you're unsure of the approach, ask on the draft
  before building it out.
- **Split it early.** If the diff is getting big, break it into a stack now,
  not after review starts.
- **Keep up with `main`.** A PR with conflicts runs no CI, so a stale draft can
  look fine when it isn't.

Keep it in draft until:

- **You've reviewed your own diff.** Read it as a reviewer would, then run an
  AI review for material issues (prompt below).
- **All CI is green.** Stacked PRs don't get the Code Quality workflow until
  they target `main`, so run `yarn build` then `yarn check` locally, plus the
  `e2e` checks or native tests (`yarn test:ios`, `yarn test:android` in
  `packages/bcsc-core`) if you changed those.
- **Sonar findings are addressed**, and Copilot's if you requested it. Fix each
  one or reply with why not, then mark Copilot's conversations resolved. For a
  Sonar issue you won't fix, **Accept** it in SonarQube or leave a comment
  saying why. `yarn lint` (and `yarn lint` in `e2e`) runs Sonar's rules, so
  most show up there first. Where the rule is wrong, add
  `// eslint-disable-next-line <rule> -- why` and Accept it in Sonar too, since
  neither side reads the other's suppressions.
- **You've run it.** On a device or simulator, through the flow you changed,
  including the unhappy path (offline, cancel, back, error).

<details>
<summary>Self-review prompt</summary>

```text
Run git fetch, then review my current branch against origin/main (git diff
origin/main...HEAD, or the parent branch if this PR is stacked, plus uncommitted
changes) for material issues only: bugs, security, data loss, broken user flows
or contracts. No style or nits. For each finding, give the file:line, a concrete
failure scenario, whether this diff introduced it or it already exists on main,
and how likely and how severe it is (common path vs edge case, and what breaks).
Verify each one against the code before reporting it. If nothing material
survives verification, say so.
```

</details>

Once it's ready, Copilot reviews it. Address its findings the same way before
you ask for a human review.

## What the check looks at

| Rule | Passes when |
|---|---|
| Linked issue | `closingIssuesReferences` is non-empty — `Closes #` or a Development-panel link — or the body has a closing keyword (`Closes #1234` or the issue URL) outside code and HTML comments |
| Sections filled | Each of the three has 15+ characters, ignoring HTML comments |

Skipped entirely for: drafts, the merge queue, bot authors, `dependencies`,
`build:`/`docs:`/`release:` titles, and `status/no-issue`.

Labels: see [labels.md](labels.md).
