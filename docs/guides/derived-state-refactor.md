# Derived-State Refactor Guide

Read before adding or refactoring app state: reading it, computing from it, or writing it. Each domain in `bcsc-theme/state/<domain>/` has a selector and one hook, plus a rule when it derives conclusions (a domain that only owns stored data, such as saved services, has none); the hook serves the domain's data and owns its writes. `store-hooks.md` covers owning stored data and moving it off native storage. Reference implementations: PR #4882 (card expiry phase, `state/account/`), PR #4977 (Home notice, `state/home/`), PR #4981 (refresh token expiry, `state/account/refresh-token.ts`), PRs #5255 and #5276 (saved services, `state/saved-services/`).

## Core rule: derive, don't store

- Store only **facts**: raw data from the server, device, or user. Never store conclusions ("isExpired", "showRenewalNotice").
- Compute conclusions on read. A stored conclusion goes stale and disagrees with its facts.
- Delete actions, reducer cases, persisted fields, and launch-time resets that only existed to hold a conclusion.
- A stored value that mixes facts with conclusions (the old `verifiedStatus` enum) is split into one fact per source (`hasCredentialRecord`, `credentialDeactivated`, `inVerifyFlow`); the conclusions move into the rule.
- A fact about a device record is set by the step that writes the record (`CREDENTIAL_RECORD_SAVED` after the finish step's native write) and by the load that reads it; nothing else sets it by hand.

## Layers

```
read:   facts (store)  →  selector  →  rule (pure fn)  →  hook  →  UI
write:  UI  →  hook  →  dispatch  →  reducer  →  facts (store)
```

| Layer            | Job                                                                     | Must not                                                                                   |
| ---------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Rule**         | Pure fn `(facts, now) => result`. The single definition of the concept. | Import React, the store, or read the clock.                                                |
| **Selector**     | Picks facts out of state and calls the rule.                            | Contain business logic.                                                                    |
| **Hook**         | Reads through the selector and memoizes; exposes the domain's writes.   | Log the derived result (see Side effects), re-implement the rule, or write another domain. |
| **Reducer**      | Applies the write to the facts and persists them.                       | Store a conclusion.                                                                        |
| **UI / effects** | Branch on the result; call the hook's writes.                           | Re-derive the answer or dispatch directly.                                                 |

## Writes

- The domain's hook is the only code that dispatches its actions; the reducer is the only code that changes its fields. The exceptions are whole-slice resets and flows that write several domains (`store-hooks.md` § Outside the hook).
- When the new facts depend on the current ones, the write takes the caller's intent (`toggleBookmark(id)`) and the hook works out the new facts from the selector, so callers never read, modify and write back. A write that records new data from the server or the user takes that data (`updateDeviceCodes(codes)`).
- Writes store facts, never a derived result.
- While the facts still live in native storage, the write delegates to the existing write path (see `store-hooks.md`).

## Facts outside the store

When the facts live in device storage that one service owns (for example the PIN attempt record):

- The rule stays a pure `get<Concept>(facts, now)` in `bcsc-theme/state/<domain>/`.
- The service's reader does the selector's job: it reads the raw record, turns it into `<Concept>Facts`, and calls the rule. Keep the step from raw record to facts a pure function.
- If a decision is followed by a write (check the lock, then record the attempt), the service does both in one step. Don't give screens a hook value to decide on; it can be out of date by the time they act.
- Add a hook only when a screen needs to follow the value live.

Reference: PR #5128 (PIN lockout).

## Naming

- Raw-input types end in `Fact`/`Facts`: `ExpiryFacts`. Readers know it is unprocessed data.
- Selectors use the Redux-style `select<Concept>` prefix (`selectAccountPhase`).
- Rule, selector and hook live together in `bcsc-theme/state/<domain>/` (`account-phase.ts`, `selectors.ts`, `useAccountPhase.ts`).
- Rules are `get<Concept>`: `getAccountPhase`. Hooks are `use<Concept>`: `useAccountPhase`.
- When the facts live outside the store, the async reader that gathers them and calls the rule is `read<Concept>` (`readPinLockout`), not `select…`: it can throw.
- A rule whose callers only need yes/no is an `is<Concept>` predicate returning `boolean` (`isRefreshTokenExpired`). Switch it to an enum result once a caller needs a third state.
- Result kinds are a string `enum` (`AccountPhaseType.Expired`), never bare string literals.

## Rule design

- One function answers the question everywhere. If two places decide it, merge them.
- Return a discriminated union; attach data only to the variants that have it (`expiresAt` on `Active`/`ExpiringSoon`).
- Take `now: Date` as a required parameter so tests control time; no `Date.now()` default. Only the hook (or an imperative caller such as a system check) creates `now`, once, and passes it to every selector so composed rules agree on the time.
- Build on another rule's result instead of repeating its logic: pass it in as a fact (`getHomeNotice` takes `accountPhase`). A rule that does no date math of its own takes no `now`.
- Order checks by authority: not applicable → authoritative server signals → missing data → computed values.
- Distinguish "nothing to judge" (`None`) from "can't tell" (`Unknown`). Never let missing data read as healthy.
- State what a missing input means in a comment on the rule. A predicate may treat missing as `false` when missing is "nothing to judge", not "fine": `isRefreshTokenExpired` returns `false` with no token because there is no session to renew, and `getAccountPhase` still reports `Unknown` without a date.
- Compare dates as calendar days, not milliseconds.
- When callers need several answers that can hold at once, return a record of booleans rather than one enum kind. Split the type on the deciding flag so combinations the rule can't produce don't type-check (`getVerificationState` splits on `isVerified`).

## Side effects

- Logging, analytics, and push sync triggered by a derived value changing live in **one** effect keyed on that value, not in the hook (every hook consumer would log).
- Log each failure once, in the service that throws it. A hook that catches the failure to stay non-throwing doesn't log it again (`useVerificationRequest`).
- Never log values that reveal PII (e.g. days until expiry reveals the expiry date).

## Testing

- Rule: table-driven unit tests covering every branch and boundary (day 0, warning-window edge, invalid date).
- Selector: maps state → facts correctly.
- Hook: connected tests with the real providers (`BasicAppContext`, seeded through `initialStateOverride`). Assert what the hook returns, including after a write, not dispatches or native calls.
- Before changing what the reducer stores, pin its transitions in tests against the old actions, then port only the dispatches; the expected values must not change (`verification-transitions.test.ts`).
- Prove tests aren't theater: gut the implementation and confirm they fail.

## Scope discipline

- Refactor is behaviour-preserving unless a change is explicitly agreed; list any behaviour change in the PR.
- Remove now-dead code (system checks, scopes, flags) in the same PR; grep for log lines or queries that referenced it.
- Once a rule exists, move every reader of its raw inputs onto the rule or its selector and delete the helpers it replaces (`isUserVerified`, `useVerificationStatus`). Grep the store fields to prove it: only diagnostics (problem reports, logs) still read them directly. A store hook that takes over existing write functions follows the PR sequence in `store-hooks.md` instead.
- Don't add re-render triggers (e.g. midnight timers) speculatively; recompute on store/context change until a need is shown.
- Enum variants with non-obvious meaning get a comment (see "Comments" in `CONVENTIONS.md`).
