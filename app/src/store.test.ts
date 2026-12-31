// Not imported via AppBanner: that would load the theme, which this suite's @bifold/core mock cannot support
import { SecurityMethod } from './bcsc-theme/state/app-security/security-method'
import { RateLimitedAction } from './bcsc-theme/state/rate-limit/rate-limit'
import { BCSCBanner } from './bcsc-theme/types/banners'
import { InstallIdSystemCheck } from './services/system-checks/InstallIdSystemCheck'
import { BCDispatchAction, BCLocalStorageKeys, initialState, migrateBCSCState, reducer } from './store'

jest.mock('react-native-config', () => ({
  BUILD_TARGET: 'bcsc',
  DEFAULT_ENVIRONMENT: '',
}))

jest.mock('react-native-device-info', () => ({
  getApplicationName: jest.fn(() => 'BCServicesCard'),
  getVersion: jest.fn(() => '4.0.0'),
  getBuildNumber: jest.fn(() => '100'),
  getSystemName: jest.fn(() => 'iOS'),
  getSystemVersion: jest.fn(() => '17.4'),
  getDeviceId: jest.fn(() => 'iPhone15,2'),
  getBundleId: jest.fn(() => 'ca.bc.gov.id.servicescard.dev'),
}))

jest.mock('react-native-bcsc-core', () => ({}))
jest.mock('react-native-uuid', () => ({ v4: jest.fn(() => 'test-uuid') }))
jest.mock('@bifold/core', () => ({
  defaultState: { preferences: {}, tours: {}, onboarding: {}, loginAttempt: {}, migration: {} },
  mergeReducers: jest.fn((_base: any, custom: any) => custom),
  reducer: jest.fn(),
  PersistentStorage: { storeValueForKey: jest.fn(), removeValueForKey: jest.fn() },
  LocalStorageKeys: { Preferences: 'PreferencesState' },
}))

import { PersistentStorage } from '@bifold/core'
import { getBundleId } from 'react-native-device-info'
import { BCSC_PROD_BUNDLE_ID } from './constants'
import { IASEnvironment } from './utils/environment'

const mockedStoreValueForKey = PersistentStorage.storeValueForKey as jest.Mock
const mockedRemoveValueForKey = PersistentStorage.removeValueForKey as jest.Mock

describe('reducer', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  const requestId = (state: typeof initialState, id?: string) =>
    reducer(state, { type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_ID, payload: [id] })

  describe('UPDATE_SECURE_SERIAL', () => {
    const serialOf = (state: typeof initialState, serial?: string) =>
      reducer(state, { type: BCDispatchAction.UPDATE_SECURE_SERIAL, payload: [serial] }).bcscSecure.serial

    it('stores the serial', () => {
      expect(serialOf(initialState, 'S12345678')).toBe('S12345678')
    })

    it('leaves no serial when the serial is cleared', () => {
      const state = { ...initialState, bcscSecure: { ...initialState.bcscSecure, serial: 'S12345678' } }

      expect(serialOf(state, undefined)).toBeUndefined()
    })
  })

  describe('SET_REGISTERED_BUILD', () => {
    // The device-info mock reports version 4.0.0, build 100
    it('stores the running build as the registered build and persists it', () => {
      const state = {
        ...initialState,
        bcsc: { ...initialState.bcsc, registeredBuild: { version: '3.9.0', build: '90' } },
      }
      const result = reducer(state, { type: BCDispatchAction.SET_REGISTERED_BUILD })

      expect(result.bcsc.registeredBuild).toEqual({ version: '4.0.0', build: '100' })
      expect(mockedStoreValueForKey).toHaveBeenCalledWith(
        BCLocalStorageKeys.BCSC,
        expect.objectContaining({ registeredBuild: { version: '4.0.0', build: '100' } })
      )
    })

    it('registers a build when none was registered before', () => {
      const result = reducer(initialState, { type: BCDispatchAction.SET_REGISTERED_BUILD })

      expect(result.bcsc.registeredBuild).toEqual({ version: '4.0.0', build: '100' })
    })

    it('returns the same state without persisting when the running build is already registered', () => {
      const state = {
        ...initialState,
        bcsc: { ...initialState.bcsc, registeredBuild: { version: '4.0.0', build: '100' } },
      }
      const result = reducer(state, { type: BCDispatchAction.SET_REGISTERED_BUILD })

      expect(result).toBe(state)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })
  })

  describe('UPDATE_ENVIRONMENT', () => {
    it('sets and persists the selected environment on a non-production bundle', () => {
      const result = reducer(initialState, {
        type: BCDispatchAction.UPDATE_ENVIRONMENT,
        payload: [IASEnvironment.QA],
      })

      expect(result.developer.environment).toBe(IASEnvironment.QA)
      expect(mockedStoreValueForKey).toHaveBeenCalledWith(BCLocalStorageKeys.Environment, IASEnvironment.QA)
    })

    it('forces and persists the production environment on the production bundle', () => {
      jest.mocked(getBundleId).mockReturnValueOnce(BCSC_PROD_BUNDLE_ID)

      const result = reducer(initialState, {
        type: BCDispatchAction.UPDATE_ENVIRONMENT,
        payload: [IASEnvironment.QA],
      })

      expect(result.developer.environment).toBe(IASEnvironment.PROD)
      expect(mockedStoreValueForKey).toHaveBeenCalledWith(BCLocalStorageKeys.Environment, IASEnvironment.PROD)
    })
  })

  it('CLEAR_BCSC preserves installId while resetting other bcsc fields', () => {
    const state = {
      ...initialState,
      bcsc: { ...initialState.bcsc, installId: 'existing-install-id', selectedNickname: 'Alice' },
    }
    const result = reducer(state, { type: BCDispatchAction.CLEAR_BCSC })

    expect(result.bcsc.installId).toBe('existing-install-id')
    expect(result.bcsc.selectedNickname).toBeUndefined()
  })

  it('CLEAR_BCSC preserves appBuildHistory but clears registeredBuild', () => {
    const history = [
      { version: '4.0.0', build: '100' },
      { version: '3.9.0', build: '90' },
    ]
    const state = {
      ...initialState,
      bcsc: { ...initialState.bcsc, appBuildHistory: history, registeredBuild: history[0] },
    }
    const result = reducer(state, { type: BCDispatchAction.CLEAR_BCSC })

    expect(result.bcsc.appBuildHistory).toEqual(history)
    expect(result.bcsc.registeredBuild).toBeUndefined()
  })

  it('CLEAR_BCSC keeps state.installId even when the payload carries a conflicting installId', () => {
    const state = {
      ...initialState,
      bcsc: { ...initialState.bcsc, installId: 'existing-install-id' },
    }
    const result = reducer(state, {
      type: BCDispatchAction.CLEAR_BCSC,
      payload: [{ installId: 'payload-supplied-id' }],
    })

    expect(result.bcsc.installId).toBe('existing-install-id')
  })

  it('CLEAR_BCSC falls back to a payload-supplied installId when state has none', () => {
    const state = {
      ...initialState,
      bcsc: { ...initialState.bcsc, installId: undefined },
    }
    const result = reducer(state, {
      type: BCDispatchAction.CLEAR_BCSC,
      payload: [{ installId: 'payload-supplied-id' }],
    })

    expect(result.bcsc.installId).toBe('payload-supplied-id')
  })

  it('SET_INSTALL_ID stores the dispatched payload value', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, installId: undefined } }
    const result = reducer(state, { type: BCDispatchAction.SET_INSTALL_ID, payload: ['new-install-id'] })

    expect(result.bcsc.installId).toBe('new-install-id')
  })

  it('KEY_ROTATION_ATTEMPTED sets and persists lastKeyRotationAttemptAt', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, lastKeyRotationAttemptAt: undefined } }
    const result = reducer(state, {
      type: BCDispatchAction.KEY_ROTATION_ATTEMPTED,
      payload: ['2026-01-01T00:00:00.000Z'],
    })

    expect(result.bcsc.lastKeyRotationAttemptAt).toBe('2026-01-01T00:00:00.000Z')
    // Losing this persistence call means the throttle timestamp resets every launch, which
    // re-fires generate/PUT/rollback-delete on every launch during a persistent outage —
    // exactly the churn the 7-day backoff exists to prevent.
    expect(mockedStoreValueForKey).toHaveBeenCalledWith(
      BCLocalStorageKeys.BCSC,
      expect.objectContaining({ lastKeyRotationAttemptAt: '2026-01-01T00:00:00.000Z' })
    )
  })

  // React reduces an action again when it retries a render after an error
  it('KEY_ROTATION_ATTEMPTED keeps and saves the time when the same action is reduced twice', () => {
    const attemptedAt = '2026-01-01T00:00:00.000Z'
    const state = {
      ...initialState,
      bcsc: { ...initialState.bcsc, lastKeyRotationAttemptAt: '2025-01-01T00:00:00.000Z' },
    }
    const action = { type: BCDispatchAction.KEY_ROTATION_ATTEMPTED, payload: [attemptedAt] }

    reducer(state, action)
    const result = reducer(state, action)

    expect(result.bcsc.lastKeyRotationAttemptAt).toBe(attemptedAt)
    expect(mockedStoreValueForKey).toHaveBeenLastCalledWith(BCLocalStorageKeys.BCSC, result.bcsc)
  })

  describe('RATE_LIMIT_RECEIVED', () => {
    const received = (state: typeof initialState, action: RateLimitedAction, retryAt: string) =>
      reducer(state, { type: BCDispatchAction.RATE_LIMIT_RECEIVED, payload: [{ action, retryAt }] })

    it('stores the retry time for one action, keeps the others and persists the blob', () => {
      const first = received(initialState, RateLimitedAction.QRTransfer, '2026-01-01T00:05:00.000Z')
      const second = received(first, RateLimitedAction.CardAdd, '2026-01-01T00:10:00.000Z')

      expect(second.bcsc.rateLimitRetryAt).toEqual({
        [RateLimitedAction.QRTransfer]: '2026-01-01T00:05:00.000Z',
        [RateLimitedAction.CardAdd]: '2026-01-01T00:10:00.000Z',
      })
      expect(mockedStoreValueForKey).toHaveBeenLastCalledWith(
        BCLocalStorageKeys.BCSC,
        expect.objectContaining({ rateLimitRetryAt: second.bcsc.rateLimitRetryAt })
      )
    })

    it('is dropped by CLEAR_BCSC', () => {
      const waiting = received(initialState, RateLimitedAction.CardAdd, '2026-01-01T00:10:00.000Z')

      const cleared = reducer(waiting, { type: BCDispatchAction.CLEAR_BCSC })

      expect(cleared.bcsc.rateLimitRetryAt).toBeUndefined()
    })
  })

  it.each([
    ['true (skipped)', true],
    ['false (opted in, unfinished)', false],
    ['undefined (reset)', undefined],
  ])('SET_VERIFICATION_SKIPPED stores and persists %s', (_label, value) => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationSkipped: undefined } }
    const result = reducer(state, { type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [value] })

    expect(result.bcsc.verificationSkipped).toBe(value)
    expect(mockedStoreValueForKey).toHaveBeenCalledWith(
      BCLocalStorageKeys.BCSC,
      expect.objectContaining({ verificationSkipped: value })
    )
  })

  it('CREDENTIAL_RECORD_SAVED only touches secure state, leaving verificationSkipped to its own action', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationSkipped: false } }
    const result = reducer(state, { type: BCDispatchAction.CREDENTIAL_RECORD_SAVED })

    expect(result.bcscSecure.hasCredentialRecord).toBe(true)
    expect(result.bcscSecure.inVerifyFlow).toBe(false)
    expect(result.bcscSecure.credentialDeactivated).toBe(false)
    expect(result.bcsc.verificationSkipped).toBe(false)
    expect(mockedStoreValueForKey).not.toHaveBeenCalledWith(BCLocalStorageKeys.BCSC, expect.anything())
  })

  describe('verification facts', () => {
    const withFacts = (facts: {
      credentialDeactivated: boolean
      inVerifyFlow: boolean
      hasCredentialRecord?: boolean
    }) => ({
      ...initialState,
      bcscSecure: { ...initialState.bcscSecure, ...facts },
    })

    it('starts with no fact set', () => {
      expect(initialState.bcscSecure).toMatchObject({
        hasCredentialRecord: false,
        credentialDeactivated: false,
        inVerifyFlow: false,
      })
    })

    it.each([true, false])('UPDATE_SECURE_IN_VERIFY_FLOW writes %s and leaves deactivation alone', (inVerifyFlow) => {
      const state = withFacts({ credentialDeactivated: true, inVerifyFlow: !inVerifyFlow })
      const result = reducer(state, { type: BCDispatchAction.UPDATE_SECURE_IN_VERIFY_FLOW, payload: [inVerifyFlow] })

      expect(result.bcscSecure).toMatchObject({ inVerifyFlow, credentialDeactivated: true })
    })

    it('CREDENTIAL_RECORD_SAVED records the record and clears both of the others', () => {
      const state = withFacts({ credentialDeactivated: true, inVerifyFlow: true })
      const result = reducer(state, { type: BCDispatchAction.CREDENTIAL_RECORD_SAVED })

      expect(result.bcscSecure).toMatchObject({
        hasCredentialRecord: true,
        credentialDeactivated: false,
        inVerifyFlow: false,
      })
    })

    it('CLEAR_SECURE_STATE keeps the flow when asked and clears the record and deactivation', () => {
      const state = withFacts({ credentialDeactivated: true, inVerifyFlow: false, hasCredentialRecord: true })
      const result = reducer(state, { type: BCDispatchAction.CLEAR_SECURE_STATE, payload: [{ inVerifyFlow: true }] })

      expect(result.bcscSecure).toMatchObject({
        hasCredentialRecord: false,
        credentialDeactivated: false,
        inVerifyFlow: true,
      })
    })
  })

  describe('REPLACE_CREDENTIAL_METADATA_IF_UNCHANGED', () => {
    const saved = {
      fullName: 'Jamie Doe',
      bcscReason: 'Approved by Agent',
      deviceCount: 1,
      deviceLimit: 5,
      cardType: 'Combined',
      lastUpdated: 1,
    }
    const next = { ...saved, bcscEvent: 'Cancel', bcscReason: 'Canceled by Card Cancel', lastUpdated: 2 }
    const withSaved = (credentialMetadata?: typeof saved) => ({
      ...initialState,
      bcsc: { ...initialState.bcsc, credentialMetadata },
    })
    const replace = (state: typeof initialState, expected: unknown, replacement: unknown) =>
      reducer(state, {
        type: BCDispatchAction.REPLACE_CREDENTIAL_METADATA_IF_UNCHANGED,
        payload: [expected, replacement],
      })

    it('applies the new details, and persists them, when the saved details are the expected ones', () => {
      const result = replace(withSaved(saved), { ...saved }, next)

      expect(result.bcsc.credentialMetadata).toEqual(next)
      expect(mockedStoreValueForKey).toHaveBeenCalledWith(
        BCLocalStorageKeys.BCSC,
        expect.objectContaining({ credentialMetadata: next })
      )
    })

    it('applies when none were saved and none were expected', () => {
      expect(replace(withSaved(undefined), undefined, next).bcsc.credentialMetadata).toEqual(next)
    })

    it('treats a missing key as equal to one set to undefined', () => {
      const result = replace(withSaved(saved), { ...saved, bcscEvent: undefined }, next)

      expect(result.bcsc.credentialMetadata).toEqual(next)
    })

    it('leaves the state alone, and persists nothing, when the saved details were cleared', () => {
      const state = withSaved(undefined)
      const result = replace(state, saved, next)

      expect(result).toBe(state)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })

    it('leaves the state alone when the saved details changed since the check', () => {
      const state = withSaved({ ...saved, lastUpdated: 3 })
      const result = replace(state, saved, next)

      expect(result).toBe(state)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })

    it('leaves the state alone when details exist but none were expected', () => {
      const state = withSaved(saved)

      expect(replace(state, undefined, next)).toBe(state)
    })
  })

  it('UPDATE_SECURE_SECURITY_METHOD stores the method on secure state without persisting it', () => {
    const result = reducer(initialState, {
      type: BCDispatchAction.UPDATE_SECURE_SECURITY_METHOD,
      payload: ['device_authentication'],
    })

    expect(result.bcscSecure.securityMethod).toBe('device_authentication')
    expect(mockedStoreValueForKey).not.toHaveBeenCalledWith(BCLocalStorageKeys.BCSC, expect.anything())
  })

  describe('UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT', () => {
    const draft = { streetAddress: '123 Main St', streetAddress2: '', city: '', province: null, postalCode: '' }
    // The address step follows the name step, so a verification in memory always carries userMetadata
    const verifying = {
      ...initialState,
      bcscSecure: { ...initialState.bcscSecure, userMetadata: { name: { first: 'John', last: 'Doe' } } },
    }

    it('keeps the draft on secure state without persisting anything', () => {
      const result = reducer(verifying, {
        type: BCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT,
        payload: [draft],
      })

      expect(result.bcscSecure.residentialAddressDraft).toEqual(draft)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })

    it('discards the draft when dispatched without one', () => {
      const state = { ...verifying, bcscSecure: { ...verifying.bcscSecure, residentialAddressDraft: draft } }
      const result = reducer(state, {
        type: BCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT,
        payload: [undefined],
      })

      expect(result.bcscSecure.residentialAddressDraft).toBeUndefined()
    })

    it('is dropped with the rest of the secure state on lock or logout', () => {
      const state = { ...verifying, bcscSecure: { ...verifying.bcscSecure, residentialAddressDraft: draft } }
      const result = reducer(state, { type: BCDispatchAction.CLEAR_SECURE_STATE })

      expect(result.bcscSecure.residentialAddressDraft).toBeUndefined()
    })

    it('refuses a draft written after the secure state was cleared, so a lock or reset cannot bring it back', () => {
      // The address screen writes its draft as it unmounts, and a lock or a verification reset unmounts
      // it by clearing the secure state first, so the write arrives on the cleared state
      const cleared = reducer(verifying, { type: BCDispatchAction.CLEAR_SECURE_STATE })
      const result = reducer(cleared, {
        type: BCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT,
        payload: [draft],
      })

      expect(result.bcscSecure.residentialAddressDraft).toBeUndefined()
    })
  })

  it('CLEAR_BCSC resets verificationSkipped to undefined', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationSkipped: false } }
    const result = reducer(state, { type: BCDispatchAction.CLEAR_BCSC })

    expect(result.bcsc.verificationSkipped).toBeUndefined()
  })

  it.each([
    ['true (started)', true],
    ['false (finished)', false],
    ['undefined (reset)', undefined],
  ])('SET_VERIFICATION_STARTED stores and persists %s', (_label, value) => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationStarted: undefined } }
    const result = reducer(state, { type: BCDispatchAction.SET_VERIFICATION_STARTED, payload: [value] })

    expect(result.bcsc.verificationStarted).toBe(value)
    expect(mockedStoreValueForKey).toHaveBeenCalledWith(
      BCLocalStorageKeys.BCSC,
      expect.objectContaining({ verificationStarted: value })
    )
  })

  it('SET_VERIFICATION_STARTED leaves the answer to the verify prompt alone', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationSkipped: true } }
    const result = reducer(state, { type: BCDispatchAction.SET_VERIFICATION_STARTED, payload: [true] })

    expect(result.bcsc.verificationSkipped).toBe(true)
  })

  it('CLEAR_BCSC resets verificationStarted to undefined', () => {
    const state = { ...initialState, bcsc: { ...initialState.bcsc, verificationStarted: true } }
    const result = reducer(state, { type: BCDispatchAction.CLEAR_BCSC })

    expect(result.bcsc.verificationStarted).toBeUndefined()
  })

  describe('UPDATE_SECURE_VERIFICATION_REQUEST_ID', () => {
    const cancelled = reducer(requestId(initialState, 'request-a'), {
      type: BCDispatchAction.VERIFICATION_STATUS_RECEIVED,
      payload: [{ status: 'cancelled', status_message: 'Face does not match' }],
    })

    it.each([
      ['a new request', 'request-b'],
      ['no request', undefined],
    ])('clears the status and its message when the ID changes to %s', (_label, id) => {
      const result = requestId(cancelled, id)

      expect(result.bcscSecure.verificationRequestId).toBe(id)
      expect(result.bcscSecure.verificationRequestStatus).toBeUndefined()
      expect(result.bcscSecure.verificationRequestStatusMessage).toBeUndefined()
    })

    it('keeps the status when the same ID is stored again', () => {
      expect(requestId(cancelled, 'request-a')).toBe(cancelled)
    })
  })

  describe('DISMISS_BANNER', () => {
    const dismiss = (state: typeof initialState, bannerId: BCSCBanner) =>
      reducer(state, { type: BCDispatchAction.DISMISS_BANNER, payload: [{ bannerId }] })

    it('records when the banner was dismissed', () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1000)

      try {
        const result = dismiss(initialState, BCSCBanner.APP_UPDATE_AVAILABLE)

        expect(result.bcsc.dismissedBanners).toEqual({ [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 } })
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('keeps the dismissals of other banners', () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(2000)
      const state = {
        ...initialState,
        bcsc: {
          ...initialState.bcsc,
          dismissedBanners: { [BCSCBanner.IAS_SERVER_NOTIFICATION]: { dismissedAt: 500 } },
        },
      }

      try {
        const result = dismiss(state, BCSCBanner.APP_UPDATE_AVAILABLE)

        expect(result.bcsc.dismissedBanners).toEqual({
          [BCSCBanner.IAS_SERVER_NOTIFICATION]: { dismissedAt: 500 },
          [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 2000 },
        })
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('moves the dismissal time forward when the same banner is dismissed again', () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(5000)
      const state = {
        ...initialState,
        bcsc: {
          ...initialState.bcsc,
          dismissedBanners: { [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 } },
        },
      }

      try {
        const result = dismiss(state, BCSCBanner.APP_UPDATE_AVAILABLE)

        expect(result.bcsc.dismissedBanners).toEqual({ [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 5000 } })
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('does not change the previous state', () => {
      const dismissedBanners = { [BCSCBanner.IAS_SERVER_NOTIFICATION]: { dismissedAt: 500 } }
      const state = { ...initialState, bcsc: { ...initialState.bcsc, dismissedBanners } }

      const result = dismiss(state, BCSCBanner.APP_UPDATE_AVAILABLE)

      expect(result).not.toBe(state)
      expect(result.bcsc.dismissedBanners).not.toBe(dismissedBanners)
      expect(dismissedBanners).toEqual({ [BCSCBanner.IAS_SERVER_NOTIFICATION]: { dismissedAt: 500 } })
      expect(state.bcsc.dismissedBanners).toBe(dismissedBanners)
    })

    it('persists the BCSC state with the dismissal', () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1000)

      try {
        dismiss(initialState, BCSCBanner.APP_UPDATE_AVAILABLE)

        expect(mockedStoreValueForKey).toHaveBeenCalledWith(
          BCLocalStorageKeys.BCSC,
          expect.objectContaining({
            dismissedBanners: { [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 } },
          })
        )
      } finally {
        nowSpy.mockRestore()
      }
    })

    it('is cleared by CLEAR_BCSC', () => {
      const state = {
        ...initialState,
        bcsc: {
          ...initialState.bcsc,
          dismissedBanners: { [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 } },
        },
      }

      const result = reducer(state, { type: BCDispatchAction.CLEAR_BCSC })

      expect(result.bcsc.dismissedBanners).toBeUndefined()
    })
  })

  describe('VERIFICATION_STATUS_RECEIVED', () => {
    const received = (state: typeof initialState, payload: object[]) =>
      reducer(state, { type: BCDispatchAction.VERIFICATION_STATUS_RECEIVED, payload })

    it('stores a cancelled status together with its message', () => {
      const result = received(initialState, [{ status: 'cancelled', status_message: 'Face does not match' }])

      expect(result.bcscSecure.verificationRequestStatus).toBe('cancelled')
      expect(result.bcscSecure.verificationRequestStatusMessage).toBe('Face does not match')
    })

    it('stores pending and leaves the message undefined', () => {
      const result = received(initialState, [{ status: 'pending', status_message: 'Waiting' }])

      expect(result.bcscSecure.verificationRequestStatus).toBe('pending')
      expect(result.bcscSecure.verificationRequestStatusMessage).toBeUndefined()
    })

    it('records a decision that follows pending', () => {
      const pending = received(initialState, [{ status: 'pending' }])

      expect(received(pending, [{ status: 'verified' }]).bcscSecure.verificationRequestStatus).toBe('verified')
    })

    describe('a late pending answer', () => {
      it('does not replace a verified decision', () => {
        const verified = received(initialState, [{ status: 'verified' }])

        expect(received(verified, [{ status: 'pending' }])).toBe(verified)
      })

      it('does not replace a cancelled decision or its message', () => {
        const cancelled = received(initialState, [{ status: 'cancelled', status_message: 'Face does not match' }])
        const result = received(cancelled, [{ status: 'pending', status_message: 'Waiting' }])

        expect(result).toBe(cancelled)
        expect(result.bcscSecure.verificationRequestStatus).toBe('cancelled')
        expect(result.bcscSecure.verificationRequestStatusMessage).toBe('Face does not match')
      })

      it('is recorded once the request has ended and the status was cleared', () => {
        const verified = received(initialState, [{ status: 'verified' }])
        const cleared = reducer(verified, { type: BCDispatchAction.CLEAR_SECURE_STATE })

        expect(received(cleared, [{ status: 'pending' }]).bcscSecure.verificationRequestStatus).toBe('pending')
      })

      it('is recorded for a new request that follows a decided one', () => {
        const first = requestId(initialState, 'request-a')
        const cancelled = received(first, [{ status: 'cancelled', status_message: 'Face does not match' }])
        const second = requestId(cancelled, 'request-b')

        expect(received(second, [{ status: 'pending' }]).bcscSecure.verificationRequestStatus).toBe('pending')
      })
    })

    it('clears an earlier cancelled message when verified arrives', () => {
      const cancelled = received(initialState, [{ status: 'cancelled', status_message: 'Face does not match' }])
      const result = received(cancelled, [{ status: 'verified' }])

      expect(result.bcscSecure.verificationRequestStatus).toBe('verified')
      expect(result.bcscSecure.verificationRequestStatusMessage).toBeUndefined()
    })

    it('ignores an unrecognised status and leaves the stored state untouched', () => {
      const pending = received(initialState, [{ status: 'pending' }])
      const result = received(pending, [{ status: 'expired', status_message: 'x' }])

      expect(result).toBe(pending)
      expect(result.bcscSecure.verificationRequestStatus).toBe('pending')
      expect(result.bcscSecure.verificationRequestStatusMessage).toBeUndefined()
    })

    it('ignores an empty payload', () => {
      const pending = received(initialState, [{ status: 'pending' }])

      expect(received(pending, [])).toBe(pending)
    })

    it.each([
      ['pending', [{ status: 'pending' }]],
      ['cancelled with a message', [{ status: 'cancelled', status_message: 'Face does not match' }]],
    ])('returns the same state object when an identical %s result is repeated', (_label, payload) => {
      const first = received(initialState, structuredClone(payload))

      expect(received(first, structuredClone(payload))).toBe(first)
    })

    it('does not write to persistent storage', () => {
      received(initialState, [{ status: 'cancelled', status_message: 'Face does not match' }])

      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })
  })

  describe('an action that needs a payload', () => {
    // Every field these actions write already holds a value, so an action that wrote over one would show
    const populated: typeof initialState = {
      ...initialState,
      developer: {
        ...initialState.developer,
        environment: IASEnvironment.QA,
        remoteDebugging: { enabledAt: new Date('2026-01-01T00:00:00.000Z'), sessionId: 123456 },
      },
      dismissPersonCredentialOffer: { personCredentialOfferDismissed: true },
      bcsc: {
        ...initialState.bcsc,
        photoPath: 'file:///photo.jpg',
        videoPath: 'file:///video.mp4',
        videoDuration: 12,
        dismissedBanners: { [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 } },
        rateLimitRetryAt: { [RateLimitedAction.CardAdd]: '2026-01-01T00:10:00.000Z' },
      },
      bcscSecure: {
        ...initialState.bcscSecure,
        walletKey: 'wallet-key',
        securityMethod: SecurityMethod.PinWithDeviceAuth,
        savedServices: ['service-a'],
        additionalEvidenceData: [{ metadata: [], documentNumber: 'A1' }],
      },
    }

    const photoMetadata = {
      label: 'front',
      content_type: 'image/jpeg',
      content_length: 10,
      date: 1767225600,
      sha256: 'abc',
      file_path: 'file:///new-photo.jpg',
    }

    const carried = [
      {
        name: 'REMOTE_DEBUGGING_STATUS_UPDATE',
        entry: { enabledAt: new Date('2026-02-02T00:00:00.000Z'), sessionId: 654321 },
        read: (state: typeof initialState) => state.developer.remoteDebugging,
        expected: { enabledAt: new Date('2026-02-02T00:00:00.000Z'), sessionId: 654321 },
      },
      {
        name: 'UPDATE_ENVIRONMENT',
        entry: IASEnvironment.SIT,
        read: (state: typeof initialState) => state.developer.environment,
        expected: IASEnvironment.SIT,
      },
      {
        name: 'PERSON_CREDENTIAL_OFFER_DISMISSED',
        entry: { personCredentialOfferDismissed: false },
        read: (state: typeof initialState) => state.dismissPersonCredentialOffer,
        expected: { personCredentialOfferDismissed: false },
      },
      {
        name: 'SAVE_PHOTO',
        entry: { photoPath: 'file:///new-photo.jpg', photoMetadata },
        read: (state: typeof initialState) => [state.bcsc.photoPath, state.bcsc.photoMetadata],
        expected: ['file:///new-photo.jpg', photoMetadata],
      },
      {
        name: 'SAVE_VIDEO',
        entry: { videoPath: 'file:///new-video.mp4', videoDuration: 30 },
        read: (state: typeof initialState) => [state.bcsc.videoPath, state.bcsc.videoDuration],
        expected: ['file:///new-video.mp4', 30],
      },
      {
        name: 'ADD_SAVED_SERVICE',
        entry: 'service-b',
        read: (state: typeof initialState) => state.bcscSecure.savedServices,
        expected: ['service-a', 'service-b'],
      },
      {
        name: 'UPDATE_SECURE_WALLET_KEY',
        entry: 'new-wallet-key',
        read: (state: typeof initialState) => state.bcscSecure.walletKey,
        expected: 'new-wallet-key',
      },
      {
        name: 'UPDATE_SECURE_SECURITY_METHOD',
        entry: SecurityMethod.DeviceAuth,
        read: (state: typeof initialState) => state.bcscSecure.securityMethod,
        expected: SecurityMethod.DeviceAuth,
      },
      {
        name: 'UPDATE_SECURE_EVIDENCE_METADATA',
        entry: [{ metadata: [], documentNumber: 'B2' }],
        read: (state: typeof initialState) => state.bcscSecure.additionalEvidenceData,
        expected: [{ metadata: [], documentNumber: 'B2' }],
      },
      {
        name: 'DISMISS_BANNER',
        entry: { bannerId: BCSCBanner.IAS_SERVER_NOTIFICATION },
        read: (state: typeof initialState) => state.bcsc.dismissedBanners,
        expected: {
          [BCSCBanner.APP_UPDATE_AVAILABLE]: { dismissedAt: 1000 },
          [BCSCBanner.IAS_SERVER_NOTIFICATION]: { dismissedAt: 5000 },
        },
      },
      {
        name: 'RATE_LIMIT_RECEIVED',
        entry: { action: RateLimitedAction.QRTransfer, retryAt: '2026-01-01T00:05:00.000Z' },
        read: (state: typeof initialState) => state.bcsc.rateLimitRetryAt,
        expected: {
          [RateLimitedAction.CardAdd]: '2026-01-01T00:10:00.000Z',
          [RateLimitedAction.QRTransfer]: '2026-01-01T00:05:00.000Z',
        },
      },
    ] as const

    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(5000)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it.each(carried)('$name leaves the state and storage untouched when it has no payload', ({ name }) => {
      const result = reducer(populated, { type: BCDispatchAction[name] })

      expect(result).toBe(populated)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
      expect(mockedRemoveValueForKey).not.toHaveBeenCalled()
    })

    it.each(carried)('$name leaves the state and storage untouched when its payload is empty', ({ name }) => {
      const result = reducer(populated, { type: BCDispatchAction[name], payload: [] })

      expect(result).toBe(populated)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
      expect(mockedRemoveValueForKey).not.toHaveBeenCalled()
    })

    it.each(carried)('$name applies the entry it carries', ({ name, entry, read, expected }) => {
      const result = reducer(populated, { type: BCDispatchAction[name], payload: [entry] })

      expect(read(result)).toEqual(expected)
    })

    // React reduces an action again when it retries a render after an error, so the second run must
    // find the payload the first one read
    it.each(carried)('$name gives the same result when the same action is reduced twice', ({ name, entry, read }) => {
      const action = { type: BCDispatchAction[name], payload: [entry] }

      const first = reducer(populated, action)
      const second = reducer(populated, action)

      expect(read(second)).toEqual(read(first))
      expect(action.payload).toEqual([entry])
    })

    it('UPDATE_ENVIRONMENT still pins production on the production bundle without a payload', () => {
      jest.mocked(getBundleId).mockReturnValueOnce(BCSC_PROD_BUNDLE_ID)

      const result = reducer(populated, { type: BCDispatchAction.UPDATE_ENVIRONMENT })

      expect(result.developer.environment).toBe(IASEnvironment.PROD)
      expect(mockedStoreValueForKey).toHaveBeenCalledWith(BCLocalStorageKeys.Environment, IASEnvironment.PROD)
    })

    it('DISMISS_BANNER ignores an entry that names no banner', () => {
      const result = reducer(populated, { type: BCDispatchAction.DISMISS_BANNER, payload: [{}] })

      expect(result).toBe(populated)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })

    it('RATE_LIMIT_RECEIVED ignores an entry that names no action', () => {
      const result = reducer(populated, {
        type: BCDispatchAction.RATE_LIMIT_RECEIVED,
        payload: [{ retryAt: '2026-01-01T00:05:00.000Z' }],
      })

      expect(result).toBe(populated)
      expect(mockedStoreValueForKey).not.toHaveBeenCalled()
    })

    describe('an entry that clears a value', () => {
      it('UPDATE_SECURE_WALLET_KEY clears the key when the entry is undefined', () => {
        const result = reducer(populated, { type: BCDispatchAction.UPDATE_SECURE_WALLET_KEY, payload: [undefined] })

        expect(result.bcscSecure.walletKey).toBeUndefined()
      })

      it('SAVE_VIDEO clears the video when the entry holds no path', () => {
        const result = reducer(populated, {
          type: BCDispatchAction.SAVE_VIDEO,
          payload: [{ videoPath: undefined, videoDuration: undefined }],
        })

        expect(result.bcsc.videoPath).toBeUndefined()
        expect(result.bcsc.videoDuration).toBeUndefined()
      })

      it('UPDATE_SECURE_EVIDENCE_METADATA clears the list when the entry is an empty list', () => {
        const result = reducer(populated, { type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA, payload: [[]] })

        expect(result.bcscSecure.additionalEvidenceData).toEqual([])
      })

      it('REMOTE_DEBUGGING_STATUS_UPDATE clears the record and removes it from storage when the entry holds no start time', () => {
        const result = reducer(populated, {
          type: BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE,
          payload: [{ enabledAt: undefined, sessionId: undefined }],
        })

        expect(result.developer.remoteDebugging).toStrictEqual({ enabledAt: undefined, sessionId: undefined })
        expect(mockedRemoveValueForKey).toHaveBeenCalledWith(BCLocalStorageKeys.RemoteDebugging)
        expect(mockedStoreValueForKey).not.toHaveBeenCalled()
      })
    })

    it('REMOTE_DEBUGGING_STATUS_UPDATE persists a record that has a start time', () => {
      const remoteDebugging = { enabledAt: new Date('2026-02-02T00:00:00.000Z'), sessionId: 654321 }

      reducer(populated, { type: BCDispatchAction.REMOTE_DEBUGGING_STATUS_UPDATE, payload: [remoteDebugging] })

      expect(mockedStoreValueForKey).toHaveBeenCalledWith(BCLocalStorageKeys.RemoteDebugging, remoteDebugging)
      expect(mockedRemoveValueForKey).not.toHaveBeenCalled()
    })
  })

  describe('an onboarding answer', () => {
    // Every answer differs from the entry its action carries, so a lost entry would show
    const answered: typeof initialState = {
      ...initialState,
      bcsc: {
        ...initialState.bcsc,
        analyticsOptIn: false,
        hasSeenOnboardingIntro: true,
        acceptedTermsOfUseVersion: '8',
      },
    }

    // React reduces an action again when it retries a render after an error
    it.each([
      { name: 'UPDATE_ANALYTICS_OPT_IN', field: 'analyticsOptIn', entry: true },
      { name: 'SEEN_ONBOARDING_INTRO', field: 'hasSeenOnboardingIntro', entry: false },
      { name: 'UPDATE_ACCEPTED_TERMS_OF_USE_VERSION', field: 'acceptedTermsOfUseVersion', entry: '9' },
    ] as const)('$name keeps and saves its entry when the same action is reduced twice', ({ name, field, entry }) => {
      const action = { type: BCDispatchAction[name], payload: [entry] }

      reducer(answered, action)
      const result = reducer(answered, action)

      expect(result.bcsc[field]).toBe(entry)
      expect(mockedStoreValueForKey).toHaveBeenLastCalledWith(BCLocalStorageKeys.BCSC, result.bcsc)
    })
  })

  describe('a token IAS issued', () => {
    const issued = [
      { name: 'UPDATE_SECURE_REFRESH_TOKEN', field: 'refreshToken' },
      { name: 'UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN', field: 'registrationAccessToken' },
    ] as const

    // React reduces an action again when it retries a render after an error
    it.each(issued)('$name keeps its token when the same action is reduced twice', ({ name, field }) => {
      const action = { type: BCDispatchAction[name], payload: ['new-token'] }

      reducer(initialState, action)
      const result = reducer(initialState, action)

      expect(result.bcscSecure[field]).toBe('new-token')
    })

    it.each(issued)('$name removes the token when it carries none', ({ name, field }) => {
      const saved = { ...initialState, bcscSecure: { ...initialState.bcscSecure, [field]: 'saved-token' } }

      const result = reducer(saved, { type: BCDispatchAction[name], payload: [] })

      expect(result.bcscSecure[field]).toBeUndefined()
    })
  })
})

describe('REMOVE_AVAILABLE_MEDIATOR', () => {
  const current = 'https://mediator.example/invite?oob=current'
  const other = 'https://mediator-dev.example/invite?oob=other'
  const withMediators = () => ({
    ...initialState,
    preferences: { ...initialState.preferences, availableMediators: [current, other], selectedMediator: current },
  })

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('drops a mediator that is not in use and persists the preferences', () => {
    const state = reducer(withMediators(), { type: BCDispatchAction.REMOVE_AVAILABLE_MEDIATOR, payload: [other] })

    expect(state.preferences.availableMediators).toEqual([current])
    expect(state.preferences.selectedMediator).toBe(current)
    expect(mockedStoreValueForKey).toHaveBeenCalledWith('PreferencesState', state.preferences)
  })

  it('keeps the selected mediator, which is in use', () => {
    const initial = withMediators()

    const state = reducer(initial, { type: BCDispatchAction.REMOVE_AVAILABLE_MEDIATOR, payload: [current] })

    expect(state).toBe(initial)
    expect(mockedStoreValueForKey).not.toHaveBeenCalled()
  })

  it('ignores a mediator that is not listed', () => {
    const initial = withMediators()

    const state = reducer(initial, {
      type: BCDispatchAction.REMOVE_AVAILABLE_MEDIATOR,
      payload: ['https://mediator-unknown.example/invite'],
    })

    expect(state).toBe(initial)
    expect(mockedStoreValueForKey).not.toHaveBeenCalled()
  })
})

describe('migrateBCSCState', () => {
  it('maps a legacy reportUUID-only blob to installId', () => {
    const result = migrateBCSCState({ reportUUID: 'x' })

    expect(result).toEqual({ bcsc: { installId: 'x' }, migrated: true })
    expect(result.bcsc).not.toHaveProperty('reportUUID')
  })

  it('removes a legacy bannerMessages field', () => {
    const result = migrateBCSCState({ bannerMessages: ['x'] })

    expect(result).toEqual({ bcsc: {}, migrated: true })
  })

  it('prefers an existing installId over a legacy reportUUID, and still strips the legacy field', () => {
    const result = migrateBCSCState({ installId: 'y', reportUUID: 'x' })

    expect(result).toEqual({ bcsc: { installId: 'y' }, migrated: true })
    expect(result.bcsc).not.toHaveProperty('reportUUID')
  })

  describe('app build seeds', () => {
    it('seeds the history from the last seen pair and the registered build from the old registered pair', () => {
      const result = migrateBCSCState({
        lastSeenAppVersion: '4.1.0',
        lastSeenAppBuildNumber: '1000',
        appVersion: '4.0.0',
        appBuildNumber: '999',
      })

      expect(result).toEqual({
        bcsc: {
          appBuildHistory: [{ version: '4.1.0', build: '1000' }],
          registeredBuild: { version: '4.0.0', build: '999' },
        },
        migrated: true,
      })
    })

    it('falls back to the registered pair for the history when nothing was last seen', () => {
      const result = migrateBCSCState({ appVersion: '4.0.0', appBuildNumber: '999' })

      expect(result.bcsc.appBuildHistory).toEqual([{ version: '4.0.0', build: '999' }])
      expect(result.bcsc.registeredBuild).toEqual({ version: '4.0.0', build: '999' })
      expect(result.migrated).toBe(true)
    })

    it('does not seed from an incomplete pair or empty strings', () => {
      const result = migrateBCSCState({ lastSeenAppVersion: '4.1.0', appVersion: '', appBuildNumber: '' })

      expect(result.bcsc).not.toHaveProperty('appBuildHistory')
      expect(result.bcsc).not.toHaveProperty('registeredBuild')
      expect(result.migrated).toBe(false)
    })

    it('does not touch an existing history or registered build', () => {
      const appBuildHistory = [{ version: '4.2.0', build: '1100' }]
      const registeredBuild = { version: '4.2.0', build: '1100' }
      const result = migrateBCSCState({
        appBuildHistory,
        registeredBuild,
        lastSeenAppVersion: '4.1.0',
        lastSeenAppBuildNumber: '1000',
        appVersion: '4.0.0',
        appBuildNumber: '999',
      })

      expect(result.bcsc.appBuildHistory).toBe(appBuildHistory)
      expect(result.bcsc.registeredBuild).toBe(registeredBuild)
    })

    it('drops the deprecated fields from the blob', () => {
      const result = migrateBCSCState({ appVersion: '4.0.0', appBuildNumber: '999' })

      expect(result.bcsc).not.toHaveProperty('appVersion')
      expect(result.bcsc).not.toHaveProperty('appBuildNumber')
    })
  })

  it('is a no-op when installId is already set and there is no legacy field (idempotent re-run)', () => {
    const result = migrateBCSCState({ installId: 'y' })

    expect(result).toEqual({ bcsc: { installId: 'y' }, migrated: false })
  })

  it('is a no-op for a blob with neither field (idempotent re-run)', () => {
    const result = migrateBCSCState({})

    expect(result).toEqual({ bcsc: {}, migrated: false })
  })

  it('stamps verificationSkipped:true (and so not started) on an onboarded blob that predates both fields', () => {
    const result = migrateBCSCState({ hasAccount: true })

    expect(result).toEqual({
      bcsc: { hasAccount: true, verificationSkipped: true, verificationStarted: false },
      migrated: true,
    })
  })

  it.each([true, false])('leaves an existing verificationSkipped (%s) untouched', (verificationSkipped) => {
    const result = migrateBCSCState({ hasAccount: true, verificationSkipped, verificationStarted: false })

    expect(result).toEqual({
      bcsc: { hasAccount: true, verificationSkipped, verificationStarted: false },
      migrated: false,
    })
  })

  it.each([
    // Continue on the prompt or Start on the Home card: launches already resumed these users
    ['started', false, true],
    ['not started', true, false],
  ])(
    'carries a blob that predates verificationStarted over as %s when verificationSkipped is %s',
    (_label, verificationSkipped, verificationStarted) => {
      const result = migrateBCSCState({ hasAccount: true, verificationSkipped })

      expect(result).toEqual({ bcsc: { hasAccount: true, verificationSkipped, verificationStarted }, migrated: true })
    }
  )

  it('leaves an existing verificationStarted untouched', () => {
    // Skipped the prompt, then started from Home: the skip answer must not reset the start
    const result = migrateBCSCState({ hasAccount: true, verificationSkipped: true, verificationStarted: true })

    expect(result).toEqual({
      bcsc: { hasAccount: true, verificationSkipped: true, verificationStarted: true },
      migrated: false,
    })
  })

  it('does not stamp either verification flag when there is no account yet (fresh install)', () => {
    const result = migrateBCSCState({ hasAccount: false })

    expect(result).toEqual({ bcsc: { hasAccount: false }, migrated: false })
  })

  it('applies the reportUUID and verification-flag migrations together', () => {
    const result = migrateBCSCState({ hasAccount: true, reportUUID: 'x' })

    expect(result).toEqual({
      bcsc: { hasAccount: true, installId: 'x', verificationSkipped: true, verificationStarted: false },
      migrated: true,
    })
    expect(result.bcsc).not.toHaveProperty('reportUUID')
  })

  it('composes with InstallIdSystemCheck so a migrated legacy id passes runCheck', () => {
    // Unit-level composition only - does not exercise the actual launch path. See
    // app/container-imp.test.ts for the real "existing install keeps its id" proof.
    const { bcsc } = migrateBCSCState({ reportUUID: 'x' })
    const check = new InstallIdSystemCheck(bcsc.installId, jest.fn())

    expect(check.runCheck()).toBe(true)
  })
})
