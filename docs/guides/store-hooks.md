# Store Hooks

Store hooks put each kind of stored data behind one hook, so the storage underneath (`bcscSecure`, `bcsc`, native, MMKV) can be swapped by changing only that hook. Read before adding a hook to `app/src/bcsc-theme/hooks/store/`. Reference: `useSavedServices` (PR #5255).

## Rules

- **Storage is private.** Only the hook knows where its data lives and how it is read or written. Callers, the hook's API and its tests stay (mostly) the same when the storage changes.
- **One hook per kind of data.** Split by meaning (tokens, device codes, card info), not by where it is stored today. Its `use<Name>` hook is the only code that reads or writes those fields, so a swap has one place to change.
- **Shared records stay shared.** When several hooks' fields are saved in one native record (such as the authorization request), each hook writes through the existing shared write path rather than its own copy.
- **Facts from a device record are read-only.** Fields set only when a record is written or loaded (`hasCredentialRecord`, `credentialDeactivated`) are exposed for reading, never written by the hook.

## API

- Design the API around what callers need, not the current storage, so it survives a swap with few or no caller changes.
- Reads and writes are synchronous when possible.
- Writes update what callers read first; any background persistence catches its own errors.
- Member names say what data they act on, so they read clearly once destructured and match the functions they replace (`updateDeviceCodes`, `truncateEvidence`, `isBookmarked`; not `update` or `clear`).
- No storage types (bcsc-core, store slices) in parameters or return values.
- Expose only what callers use. Memoize callbacks and the return value.

## Outside the hook

- **Resets:** whole-slice actions (`CLEAR_BCSC`, `CLEAR_SECURE_STATE`). No `clear<Name>` unless a feature clears only that data.
- **Flows that write several hooks' data** (`completeVerification`, verification reset) stay where they are for now. A flow hook that calls the store hooks is a later step; never a hook that combines them all.
- **Native write paths are temporary.** Don't add guards or queues for their races unless a bug is observed.

## Migrating

1. **PR 1:** Add the hook, delegating to the existing functions (`useSecureActions`, utils) rather than copying them, and mark those functions `@deprecated`, pointing at the hook.
2. **PR 2:** Move every caller to the hook, and mark the old store fields `@deprecated`.
3. **Later:** When the storage moves, follow `native-to-app-storage-migration.md`: the import and reset rules there apply, and callers of the hook don't change. A write that changes several fields then becomes a single dispatch.

## Testing

Render with `BasicAppContext` (real reducer) and seed via `initialStateOverride`. Tests cover the hook's behaviour, not its implementation details: assert the values it returns, not dispatches or native calls. A storage swap then only changes the seed.
