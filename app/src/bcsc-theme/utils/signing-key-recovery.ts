import { AppError, isAppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { BcscNativeError, isBcscNativeError, RegisteredNativeAccount } from 'react-native-bcsc-core'
import BCSCApiClient from '../api/client'
import { DeviceRegistration, readDeviceRegistrationStrict } from '../services/device-registration'
import { describeError, fetchRegistrationView } from './key-recovery'
import { rotateSigningKey } from './key-rotation'

/** iOS rejects with this when signing finds no usable key; its `userInfo.census` describes the keychain. */
const NO_KEYS_FOUND_CODE = 'E_NO_KEYS_FOUND'

/** Bounds the registration check, so an unreachable IAS fails the attempt rather than holding it. */
const REGISTRATION_CHECK_TIMEOUT_MS = 15_000

/**
 * What became of a missing signing key. Recorded on the error as `signing_key_recovery`, so a problem report
 * says why the key was not replaced.
 */
export type SigningKeyRecoveryOutcome =
  | 'recovered'
  /**
   * No client ID, issuer or registration token is stored, so there is nothing to register a key with. Expected after
   * a move to a new phone: the token is stored for this device only. The user is offered to set the app up again
   * (`findMissingSetupError`), so this is only reported when the reads confirmed it.
   */
  | 'no_registration'
  /** The stored registration could not be read, e.g. the keychain was locked or unavailable. */
  | 'registration_unreadable'
  /** IAS was unreachable or refused the registration token. No key was created, so the next attempt starts clean. */
  | 'registration_check_failed'
  /**
   * No new key could be created, or IAS did not take it. A key IAS did not take is deleted again, so the next attempt
   * starts clean; one that could not be deleted stays on the device, and no other is created this app session.
   */
  | 'update_failed'
  /** IAS took a new key, but signing still finds none. */
  | 'replacement_not_found'
  /** A key created earlier this app session is still on the device; no other is created until the app restarts. */
  | 'already_replaced'

export type SigningKeyRecoveryDeps = {
  apiClient: BCSCApiClient
  account: RegisteredNativeAccount
  /** Saves the registration on the device and in the store, as `useSecureActions().saveRegistration` does. */
  saveRegistration: (registration: DeviceRegistration) => Promise<void>
}

// Module state: signers that find the key missing together share one recovery; a session leaves at most one new key
let inFlightRecovery: Promise<SigningKeyRecoveryOutcome> | null = null
let replacedThisSession = false

const isNoSigningKeysRejection = (error: unknown): error is BcscNativeError =>
  isBcscNativeError(error) && error.code === NO_KEYS_FOUND_CODE

const noSigningKeysError = (cause: unknown, outcome: SigningKeyRecoveryOutcome): AppError =>
  AppError.fromErrorDefinition(ErrorRegistry.NO_SIGNING_KEYS, { cause, context: { signing_key_recovery: outcome } })

const recover = async ({
  apiClient,
  account,
  saveRegistration,
}: SigningKeyRecoveryDeps): Promise<SigningKeyRecoveryOutcome> => {
  const { logger } = apiClient

  if (replacedThisSession) {
    logger.error('[SigningKeyRecovery] event=already_replaced a key created this session is still on the device')
    return 'already_replaced'
  }

  let registration: DeviceRegistration | null
  try {
    // Strict: a token iOS could not read must not count as none, which offers setting up again
    registration = await readDeviceRegistrationStrict(account)
  } catch (error) {
    logger.error(`[SigningKeyRecovery] event=registration_unreadable ${describeError(error)}`)
    return 'registration_unreadable'
  }

  if (!registration) {
    logger.error('[SigningKeyRecovery] event=no_registration no stored registration to register a key with')
    return 'no_registration'
  }

  // Checked before a key exists: a key IAS never takes would stay on the device and fail every request with a 401
  let checkedToken: string | undefined
  try {
    const { clientId, registrationAccessToken } = registration
    const { data } = await fetchRegistrationView(
      apiClient,
      clientId,
      registrationAccessToken,
      REGISTRATION_CHECK_TIMEOUT_MS
    )
    checkedToken = data?.registration_access_token
  } catch (error) {
    logger.error(`[SigningKeyRecovery] event=registration_check_failed no key created: ${describeError(error)}`)
    return 'registration_check_failed'
  }

  if (checkedToken && checkedToken !== registration.registrationAccessToken) {
    registration = { ...registration, registrationAccessToken: checkedToken }
    await saveRegistration(registration).catch((error) => {
      logger.error(`[SigningKeyRecovery] event=failed_save_checked_token ${describeError(error)}`)
    })
  }

  let rotation: Awaited<ReturnType<typeof rotateSigningKey>>
  try {
    rotation = await rotateSigningKey(apiClient, registration, logger)
  } catch (error) {
    // Whether its new key remains is not known, so no other is created this session
    replacedThisSession = true
    logger.error(`[SigningKeyRecovery] event=update_failed ${describeError(error)}`)
    return 'update_failed'
  }

  // A key that was never created, or was deleted again, leaves nothing behind: the next attempt may create one
  replacedThisSession = rotation.newKeyRemains

  if (rotation.newRegistrationAccessToken) {
    const rotated = { ...registration, registrationAccessToken: rotation.newRegistrationAccessToken }
    await saveRegistration(rotated).catch((error) => {
      logger.error(`[SigningKeyRecovery] event=failed_save_rotated_token ${describeError(error)}`)
    })
  }

  if (rotation.status !== 'rotated') {
    logger.error(`[SigningKeyRecovery] event=update_failed key replacement ended '${rotation.status}'`)
    return 'update_failed'
  }

  logger.info(`[SigningKeyRecovery] event=recovered confirmed=${rotation.confirmed}`)
  return 'recovered'
}

const recoverOnce = (deps: SigningKeyRecoveryDeps): Promise<SigningKeyRecoveryOutcome> => {
  inFlightRecovery ??= recover(deps).finally(() => {
    inFlightRecovery = null
  })

  return inFlightRecovery
}

/**
 * Runs `sign`. When it finds no signing key (iOS `E_NO_KEYS_FOUND`), puts a new key in place once and signs
 * again: the stored registration is checked with IAS, then a key is generated and registered (`rotateSigningKey`).
 * The client ID and device code stay the same, so a verification in progress carries on. Android never reports a
 * missing key here, because it generates one when it signs.
 *
 * A `sign` that starts while a recovery is under way waits for it to end first: signing would otherwise pick up the
 * new key before IAS has taken it, and the request would fail with a 401.
 *
 * @throws The `sign` failure unchanged when it is not a missing key. Otherwise a NO_SIGNING_KEYS AppError whose
 *   `signing_key_recovery` context says why the key was not replaced, with the native rejection, and the keychain
 *   census it carries, as the cause. A `sign` that waited for another caller's recovery has no rejection of its own.
 */
export const withSigningKeyRecovery = async <T>(sign: () => Promise<T>, deps: SigningKeyRecoveryDeps): Promise<T> => {
  if (inFlightRecovery) {
    const outcome = await inFlightRecovery

    if (outcome !== 'recovered') {
      throw noSigningKeysError(undefined, outcome)
    }
  }

  try {
    return await sign()
  } catch (error) {
    if (!isNoSigningKeysRejection(error)) {
      throw error
    }

    deps.apiClient.logger.warn('[SigningKeyRecovery] event=no_signing_keys', { census: error.userInfo?.census })
    const outcome = await recoverOnce(deps)

    if (outcome !== 'recovered') {
      throw noSigningKeysError(error, outcome)
    }
  }

  try {
    return await sign()
  } catch (error) {
    if (isNoSigningKeysRejection(error)) {
      deps.apiClient.logger.error('[SigningKeyRecovery] event=replacement_not_found', {
        census: error.userInfo?.census,
      })
      throw noSigningKeysError(error, 'replacement_not_found')
    }

    throw error
  }
}

/** How far down a cause chain to look. Wrappers such as the 2412 nest the missing-key error a level or two down. */
const MAX_CAUSE_DEPTH = 5

/**
 * Finds the error that says the phone has neither a signing key nor a registration to register a new one with, as
 * after a move to a new phone. Trying again cannot help then; only setting the app up again can.
 *
 * @returns The NO_SIGNING_KEYS AppError in `error`'s cause chain whose recovery found no registration, if any.
 */
export const findMissingSetupError = (error: unknown): AppError | undefined => {
  let current: unknown = error

  for (let depth = 0; current instanceof Error && depth <= MAX_CAUSE_DEPTH; depth++) {
    if (
      isAppError(current, AppEventCode.NO_SIGNING_KEYS) &&
      current.context.signing_key_recovery === 'no_registration'
    ) {
      return current
    }
    current = current.cause
  }

  return undefined
}

/**
 * Drops the shared recovery and the once-per-session limit, so one case cannot affect the next. Tests call this
 * between cases; production code must not.
 */
export const resetSigningKeyRecoveryForTests = (): void => {
  inFlightRecovery = null
  replacedThisSession = false
}
