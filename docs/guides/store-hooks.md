# Store Hooks

Each kind of stored data has one hook that owns reading and writing it, so the storage underneath (`bcscSecure`, `bcsc`, native, MMKV) can be swapped by changing only that domain. It is the hook layer of the derived-state pattern: read `derived-state-refactor.md` first for the selector, hook and (when the domain derives anything) rule layers. This guide covers owning the data, the hook's API and moving data off native storage. Reference: `useSavedServices` in `bcsc-theme/state/saved-services/` (PRs #5255 and #5276).

## Rules

- **Storage is private.** Only the domain's selector and write path know where its data lives. Callers, the hook's API and its tests stay (mostly) the same when the storage changes.
- **One hook per kind of data.** Split by meaning (tokens, device codes, card info), not by where it is stored today. The hook lives in `bcsc-theme/state/<domain>/` with its rule and selector; only they read or write those fields.
- **Shared records stay shared.** When several hooks' fields are saved in one native record (such as the authorization request), each hook writes through the existing shared write path rather than its own copy.
- **Facts from a device record change only with the record.** Fields such as `hasCredentialRecord` and `credentialDeactivated` are set when the hook writes or deletes that record and when the record is loaded; no setter changes them on their own.

## API

- Design the API around what callers need, not the current storage, so it survives a swap with few or no caller changes.
- Reads and writes are synchronous when possible.
- Writes update what callers read first; any background persistence catches its own errors. The exceptions throw to the caller: a write where a stale read is unsafe writes native storage first (the credential record), and a write the next unlock reads back awaits its native copy (the device codes).
- A write that delegates to an existing function keeps that function's error behaviour and what its promise waits for, so moving callers changes no behaviour. The rule above applies once the hook writes the storage itself.
- Member names say what data they act on, so they read clearly once destructured and match the functions they replace (`updateDeviceCodes`, `truncateEvidence`, `isBookmarked`; not `update` or `clear`).
- No storage types (bcsc-core, store slices) in parameters or return values.
- Expose only what callers use. Memoize callbacks and the return value.

## Outside the hook

- **Resets:** whole-slice actions (`CLEAR_BCSC`, `CLEAR_SECURE_STATE`). No `clear<Name>` unless a feature clears only that data.
- **Flows that write several hooks' data** (`completeVerification`, verification reset) stay where they are for now. A flow hook that calls the store hooks is a later step; never a hook that combines them all.
- **Native write paths are temporary.** Don't add guards or queues for their races unless a bug is observed.

## Migrating

1. **PR 1:** Add the selector and hook (and a rule, if the domain derives anything) in `bcsc-theme/state/<domain>/`. The hook's writes delegate to the existing functions (`useSecureActions`, utils) rather than copying them; mark those functions `@deprecated`, pointing at the hook.
2. **PR 2:** Move every caller to the hook, and mark the old store fields `@deprecated`. A small change can combine PRs 1 and 2.
3. **PR 3:** Remove the deprecated functions once nothing else calls them. If the hook still needs their native write path, move that path where the hook can call it (one shared helper for a shared record), never a copy.
4. **Later:** When the storage moves, follow `native-to-app-storage-migration.md`: the import and reset rules there apply, and callers of the hook don't change. The hook's writes then dispatch directly, and a write that changes several fields becomes a single dispatch.

## Testing

Follow the testing section of `derived-state-refactor.md`. Seed the store, not native mocks, so a storage swap only changes the seed.
