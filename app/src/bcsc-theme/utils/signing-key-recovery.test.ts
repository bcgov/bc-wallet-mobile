jest.mock('../services/device-registration', () => ({
  readDeviceRegistrationStrict: jest.fn(),
}))

jest.mock('./key-recovery', () => ({
  ...jest.requireActual('./key-recovery'),
  fetchRegistrationView: jest.fn(),
}))

jest.mock('./key-rotation', () => ({
  rotateSigningKey: jest.fn(),
}))

import { AppError, isAppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { readDeviceRegistrationStrict } from '../services/device-registration'
import { fetchRegistrationView } from './key-recovery'
import { KeyRotationResult, rotateSigningKey } from './key-rotation'
import { findMissingSetupError, resetSigningKeyRecoveryForTests, withSigningKeyRecovery } from './signing-key-recovery'

const REGISTRATION = {
  clientId: 'client-abc',
  issuer: 'https://example.test/device/',
  registrationAccessToken: 'rat-1',
}
const ACCOUNT = { clientID: 'client-abc', issuer: 'https://example.test/device/' } as any

/** The rejection iOS gives when signing finds no key, with the keychain census it carries. */
const noKeysError = () =>
  Object.assign(new Error('No keys available to sign the JWT.'), {
    code: 'E_NO_KEYS_FOUND',
    userInfo: {
      site: 'createPreVerificationJWT.select_key',
      keyCount: 0,
      census: { signingQuery: { status: -25300, count: 0 } },
    },
  })

const makeApiClient = () =>
  ({
    logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
    endpoints: { registration: 'https://example.test/device/register' },
  }) as any

const recoveryOutcome = (error: unknown) => {
  if (!isAppError(error, AppEventCode.NO_SIGNING_KEYS)) {
    throw new Error(`expected a NO_SIGNING_KEYS AppError, got ${String(error)}`)
  }
  return error.getChainedContext().signing_key_recovery
}

/** A promise the test settles itself, to hold one step until another has started. */
const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

describe('withSigningKeyRecovery', () => {
  const saveRegistration = jest.fn()
  let apiClient: ReturnType<typeof makeApiClient>

  const run = (sign: () => Promise<string>) =>
    withSigningKeyRecovery(sign, { apiClient, account: ACCOUNT, saveRegistration })

  beforeEach(() => {
    resetSigningKeyRecoveryForTests()
    apiClient = makeApiClient()
    saveRegistration.mockResolvedValue(undefined)
    jest.mocked(readDeviceRegistrationStrict).mockResolvedValue(REGISTRATION)
    jest.mocked(fetchRegistrationView).mockResolvedValue({ data: {} } as any)
    jest.mocked(rotateSigningKey).mockResolvedValue({ status: 'rotated', confirmed: true, newKeyRemains: true })
  })

  it('signs once and leaves the registration alone when a key exists', async () => {
    const sign = jest.fn().mockResolvedValue('jwt')

    await expect(run(sign)).resolves.toBe('jwt')

    expect(sign).toHaveBeenCalledTimes(1)
    expect(readDeviceRegistrationStrict).not.toHaveBeenCalled()
  })

  it('passes other signing failures through untouched', async () => {
    const keychainLocked = Object.assign(new Error('Keychain locked'), { code: 'E_KEYSTORE_ERROR' })

    await expect(run(jest.fn().mockRejectedValue(keychainLocked))).rejects.toBe(keychainLocked)

    expect(readDeviceRegistrationStrict).not.toHaveBeenCalled()
  })

  it('replaces a missing key with one IAS has accepted, then signs again', async () => {
    const sign = jest.fn().mockRejectedValueOnce(noKeysError()).mockResolvedValueOnce('jwt')

    await expect(run(sign)).resolves.toBe('jwt')

    expect(readDeviceRegistrationStrict).toHaveBeenCalledWith(ACCOUNT)
    expect(fetchRegistrationView).toHaveBeenCalledWith(apiClient, 'client-abc', 'rat-1', expect.any(Number))
    expect(rotateSigningKey).toHaveBeenCalledWith(apiClient, REGISTRATION, apiClient.logger)
    expect(sign).toHaveBeenCalledTimes(2)
  })

  it('checks the registration with IAS first, and creates no key when the check fails', async () => {
    jest.mocked(fetchRegistrationView).mockRejectedValueOnce(new Error('Network Error'))
    const missingKey = noKeysError()

    const error = await run(jest.fn().mockRejectedValue(missingKey)).catch((e: unknown) => e)

    expect(recoveryOutcome(error)).toBe('registration_check_failed')
    expect((error as AppError).cause).toBe(missingKey)
    expect(rotateSigningKey).not.toHaveBeenCalled()
  })

  it('recovers on the next attempt after a failed check', async () => {
    jest.mocked(fetchRegistrationView).mockRejectedValueOnce(new Error('Network Error'))
    const sign = jest
      .fn()
      .mockRejectedValueOnce(noKeysError())
      .mockRejectedValueOnce(noKeysError())
      .mockResolvedValueOnce('jwt')

    await expect(run(sign)).rejects.toBeInstanceOf(AppError)
    await expect(run(sign)).resolves.toBe('jwt')

    expect(rotateSigningKey).toHaveBeenCalledTimes(1)
  })

  it('does not recover a device with no stored registration', async () => {
    jest.mocked(readDeviceRegistrationStrict).mockResolvedValueOnce(null)

    const error = await run(jest.fn().mockRejectedValue(noKeysError())).catch((e: unknown) => e)

    expect(recoveryOutcome(error)).toBe('no_registration')
    expect(fetchRegistrationView).not.toHaveBeenCalled()
    expect(rotateSigningKey).not.toHaveBeenCalled()
  })

  it('does not recover when the stored registration cannot be read', async () => {
    jest.mocked(readDeviceRegistrationStrict).mockRejectedValueOnce(new Error('E_120_KEYCHAIN_UNAVAILABLE_ERROR'))

    const error = await run(jest.fn().mockRejectedValue(noKeysError())).catch((e: unknown) => e)

    expect(recoveryOutcome(error)).toBe('registration_unreadable')
    expect(rotateSigningKey).not.toHaveBeenCalled()
  })

  it('saves a registration token that the check or the update rotated', async () => {
    jest.mocked(fetchRegistrationView).mockResolvedValueOnce({ data: { registration_access_token: 'rat-2' } } as any)
    jest.mocked(rotateSigningKey).mockResolvedValueOnce({
      status: 'rotated',
      confirmed: true,
      newKeyRemains: true,
      newRegistrationAccessToken: 'rat-3',
    })
    const sign = jest.fn().mockRejectedValueOnce(noKeysError()).mockResolvedValueOnce('jwt')

    await run(sign)

    const checked = { ...REGISTRATION, registrationAccessToken: 'rat-2' }
    expect(saveRegistration).toHaveBeenNthCalledWith(1, checked)
    expect(rotateSigningKey).toHaveBeenCalledWith(apiClient, checked, apiClient.logger)
    expect(saveRegistration).toHaveBeenNthCalledWith(2, { ...REGISTRATION, registrationAccessToken: 'rat-3' })
  })

  it('reports an update that IAS did not accept', async () => {
    jest.mocked(rotateSigningKey).mockResolvedValueOnce({ status: 'failed', confirmed: false, newKeyRemains: true })

    const error = await run(jest.fn().mockRejectedValue(noKeysError())).catch((e: unknown) => e)

    expect(recoveryOutcome(error)).toBe('update_failed')
  })

  it.each<[string, KeyRotationResult]>([
    ['no key could be created', { status: 'failed', confirmed: false, newKeyRemains: false }],
    ['the key IAS did not take was deleted again', { status: 'rolled_back', confirmed: false, newKeyRemains: false }],
  ])('recovers on the next attempt when %s', async (_reason, rotation) => {
    jest.mocked(rotateSigningKey).mockResolvedValueOnce(rotation)
    const sign = jest
      .fn()
      .mockRejectedValueOnce(noKeysError())
      .mockRejectedValueOnce(noKeysError())
      .mockResolvedValueOnce('jwt')

    expect(recoveryOutcome(await run(sign).catch((e: unknown) => e))).toBe('update_failed')
    await expect(run(sign)).resolves.toBe('jwt')

    expect(rotateSigningKey).toHaveBeenCalledTimes(2)
  })

  it.each<[string, () => Promise<KeyRotationResult>]>([
    [
      'the key IAS did not take could not be deleted',
      () => Promise.resolve({ status: 'failed', confirmed: false, newKeyRemains: true }),
    ],
    ['the update threw, so its key may remain', () => Promise.reject(new Error('Unexpected'))],
  ])('creates no other key this session when %s', async (_reason, update) => {
    jest.mocked(rotateSigningKey).mockImplementationOnce(update)
    const sign = jest.fn().mockRejectedValue(noKeysError())

    const first = await run(sign).catch((e: unknown) => e)
    const second = await run(sign).catch((e: unknown) => e)

    expect(recoveryOutcome(first)).toBe('update_failed')
    expect(recoveryOutcome(second)).toBe('already_replaced')
    expect(rotateSigningKey).toHaveBeenCalledTimes(1)
  })

  it('creates at most one replacement key per app session', async () => {
    // The replacement is not visible to signing either
    const sign = jest.fn().mockRejectedValue(noKeysError())

    const first = await run(sign).catch((e: unknown) => e)
    const second = await run(sign).catch((e: unknown) => e)

    expect(recoveryOutcome(first)).toBe('replacement_not_found')
    expect(recoveryOutcome(second)).toBe('already_replaced')
    expect(rotateSigningKey).toHaveBeenCalledTimes(1)
  })

  it('runs one recovery for signers that find the key missing together', async () => {
    let calls = 0
    const sign = jest.fn(async () => {
      calls++
      if (calls <= 2) {
        throw noKeysError()
      }
      return 'jwt'
    })

    await expect(Promise.all([run(sign), run(sign)])).resolves.toEqual(['jwt', 'jwt'])

    expect(rotateSigningKey).toHaveBeenCalledTimes(1)
  })

  describe('a signer that starts while the new key is being registered', () => {
    let keyGenerated: ReturnType<typeof deferred>
    let registrationDone: ReturnType<typeof deferred>
    let events: string[]
    let signNow: jest.Mock<Promise<string>, []>

    beforeEach(() => {
      keyGenerated = deferred()
      registrationDone = deferred()
      events = []
      // Signs as soon as it is called: the new key is there to sign with, whether IAS has it or not
      signNow = jest.fn(async () => {
        events.push('signed')
        return 'jwt-2'
      })
    })

    /** The first signer finds the key missing; its recovery holds the update until the test lets IAS answer. */
    const startRecovery = (rotation: KeyRotationResult) => {
      jest.mocked(rotateSigningKey).mockImplementationOnce(async () => {
        // From here on the new key is in the keychain, and IAS does not know it yet
        keyGenerated.resolve()
        await registrationDone.promise
        events.push('registration done')
        return rotation
      })

      return run(jest.fn().mockRejectedValueOnce(noKeysError()).mockResolvedValueOnce('jwt-1'))
    }

    it('waits until IAS has taken the key before signing', async () => {
      const first = startRecovery({ status: 'rotated', confirmed: true, newKeyRemains: true })
      await keyGenerated.promise

      const second = run(signNow)
      registrationDone.resolve()

      await expect(Promise.all([first, second])).resolves.toEqual(['jwt-1', 'jwt-2'])
      expect(events).toEqual(['registration done', 'signed'])
      expect(rotateSigningKey).toHaveBeenCalledTimes(1)
    })

    it('fails with the recovery outcome, without signing, when IAS did not take the key', async () => {
      const first = startRecovery({ status: 'failed', confirmed: false, newKeyRemains: true }).catch((e: unknown) => e)
      await keyGenerated.promise

      const second = run(signNow).catch((e: unknown) => e)
      registrationDone.resolve()

      expect(recoveryOutcome(await first)).toBe('update_failed')
      expect(recoveryOutcome(await second)).toBe('update_failed')
      expect(signNow).not.toHaveBeenCalled()
    })
  })

  describe('findMissingSetupError', () => {
    it('finds the missing-key error of a phone with no registration, under the 2412 that wraps it', async () => {
      jest.mocked(readDeviceRegistrationStrict).mockResolvedValueOnce(null)
      const error = await run(jest.fn().mockRejectedValue(noKeysError())).catch((e: unknown) => e)
      const prompts2412 = AppError.fromErrorDefinition(ErrorRegistry.VIDEO_PROMPTS_MISSING, { cause: error })

      expect(findMissingSetupError(prompts2412)).toBe(error)
    })

    it('finds nothing when the key could not be replaced for another reason', async () => {
      jest.mocked(fetchRegistrationView).mockRejectedValueOnce(new Error('Network Error'))

      const error = await run(jest.fn().mockRejectedValue(noKeysError())).catch((e: unknown) => e)

      expect(findMissingSetupError(error)).toBeUndefined()
    })

    it('finds nothing in other errors', () => {
      expect(findMissingSetupError(new Error('Network Error'))).toBeUndefined()
      expect(findMissingSetupError(undefined)).toBeUndefined()
    })
  })
})
