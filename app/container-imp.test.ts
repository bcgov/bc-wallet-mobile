import { DispatchAction, LocalStorageKeys, PersistentStorage, TOKENS } from '@bifold/core'
import { RemoteLogger, RemoteLoggerOptions } from '@bifold/remote-logs'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import { Config } from 'react-native-config'
import { getBuildNumber, getVersion } from 'react-native-device-info'
import { AppContainer } from './container-imp'
import { useDeveloperSettings } from './src/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { BCLocalStorageKeys } from './src/store'
import { MAX_APP_BUILD_HISTORY } from './src/utils/app-build'

// LOAD_STATE-level regression test for the reportUUID -> installId migration (issue #4325):
// pins the real TOKENS.LOAD_STATE wiring, which migrateBCSCState()/InstallIdSystemCheck's own
// unit tests structurally cannot observe.
// PersistentStorage is spied on (not module-mocked) so this file and container-imp.ts resolve to the same class object.

jest.mock('react-native-config', () => ({
  Config: { BUILD_TARGET: 'bcsc', OCA_URL: '' },
  BUILD_TARGET: 'bcsc',
  OCA_URL: '',
}))

// loadLoginAttempt() (awaited by LOAD_STATE) needs react-native-keychain; a falsy getGenericPassword means "no stored credentials".
jest.mock('react-native-keychain', () => ({
  default: { getGenericPassword: jest.fn().mockResolvedValue(false) },
  getGenericPassword: jest.fn().mockResolvedValue(false),
}))

let mockStoredValues: Record<string, unknown>

// A persisted blob that already records the running build, so loading it writes nothing back
const runningBuildBlob = () => ({ appBuildHistory: [{ version: getVersion(), build: getBuildNumber() }] })

const buildContainer = () => {
  const registrations = new Map<unknown, unknown>()
  const fakeChildContainer = {
    registerInstance: jest.fn((token: unknown, value: unknown) => registrations.set(token, value)),
  }
  const fakeBifoldContainer = { container: { createChildContainer: () => fakeChildContainer } } as never

  const logger = new RemoteLogger({} as RemoteLoggerOptions) // class is mocked globally in jestSetup.js
  new AppContainer(fakeBifoldContainer, ((k: string) => k) as never, jest.fn(), jest.fn(), logger).init()

  return { registrations, logger }
}

describe('AppContainer TOKENS.LOAD_STATE (reportUUID -> installId migration wiring)', () => {
  let getValueForKeySpy: jest.SpyInstance
  let storeValueForKeySpy: jest.SpyInstance
  // Snapshots synchronously here (like the real storeValueForKey's JSON.stringify) rather than
  // recording the live object reference - otherwise a later mutation (e.g. the scrub) would
  // silently rewrite what this test sees, regardless of the actual write ordering.
  let storeCalls: { key: unknown; value: unknown }[]

  beforeEach(() => {
    mockStoredValues = {}
    storeCalls = []
    getValueForKeySpy = jest
      .spyOn(PersistentStorage.prototype, 'getValueForKey')
      .mockImplementation((key: string) => Promise.resolve(mockStoredValues[key] as never))
    storeValueForKeySpy = jest
      .spyOn(PersistentStorage, 'storeValueForKey')
      .mockImplementation((key: unknown, value: unknown) => {
        const snapshot = JSON.parse(JSON.stringify(value))
        storeCalls.push({ key, value: snapshot })
        // A successful write changes what the next load reads, as real storage does
        mockStoredValues[key as string] = snapshot
        return Promise.resolve(undefined)
      })
  })

  afterEach(() => {
    getValueForKeySpy.mockRestore()
    storeValueForKeySpy.mockRestore()
  })

  it('migrates a legacy-persisted reportUUID into installId on the STATE_DISPATCH payload, persisting the scrubbed blob', async () => {
    // photoPath seeds a transient field the scrub nulls out, so the assertion below actually pins write-after-scrub ordering.
    mockStoredValues[BCLocalStorageKeys.BCSC] = {
      appVersion: '1.0.0',
      reportUUID: 'x',
      photoPath: 'file://leftover.jpg',
    }

    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)

    expect(dispatch).toHaveBeenCalledTimes(1)
    const dispatched = dispatch.mock.calls[0][0]
    expect(dispatched.type).toBe(DispatchAction.STATE_DISPATCH)

    const state = dispatched.payload[0]
    expect(state.bcsc.installId).toBe('x')
    expect(state.bcsc).not.toHaveProperty('reportUUID')

    // Write-back happens after the transient-field scrub (see container-imp.ts), so the persisted blob must be migrated *and* scrubbed.
    expect(storeCalls).toHaveLength(1)
    const [{ key: writtenKey, value: writtenBlob }] = storeCalls as [{ key: string; value: Record<string, unknown> }]
    expect(writtenKey).toBe(BCLocalStorageKeys.BCSC)
    expect(writtenBlob.installId).toBe('x')
    expect(writtenBlob).not.toHaveProperty('reportUUID')
    // photoPath is absent, not merely undefined, because JSON.stringify (replicated in storeCalls above) drops undefined-valued keys.
    expect(writtenBlob).not.toHaveProperty('photoPath')
  })

  it('leaves installId undefined for a fresh install with nothing persisted, recording the running build', async () => {
    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)

    const state = dispatch.mock.calls[0][0].payload[0]
    expect(state.bcsc.installId).toBeUndefined()
    expect(state.bcsc.appBuildHistory).toEqual([{ version: getVersion(), build: getBuildNumber() }])
    expect(storeCalls).toHaveLength(1)
    expect(storeCalls[0].key).toBe(BCLocalStorageKeys.BCSC)
  })

  it('records an updated build ahead of the previous one', async () => {
    const previousBuild = { version: '3.9.0', build: '1' }
    mockStoredValues[BCLocalStorageKeys.BCSC] = { installId: 'id', appBuildHistory: [previousBuild] }

    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)

    const state = dispatch.mock.calls[0][0].payload[0]
    expect(state.bcsc.appBuildHistory).toEqual([{ version: getVersion(), build: getBuildNumber() }, previousBuild])
    expect(storeCalls).toHaveLength(1)
  })

  it('persists a new build when the history is already at the cap, even though its length does not change', async () => {
    const fullHistory = Array.from({ length: MAX_APP_BUILD_HISTORY }, (_, i) => ({
      version: '3.9.0',
      build: String(MAX_APP_BUILD_HISTORY - i),
    }))
    mockStoredValues[BCLocalStorageKeys.BCSC] = { installId: 'id', appBuildHistory: fullHistory }

    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)

    const runningBuild = { version: getVersion(), build: getBuildNumber() }
    const state = dispatch.mock.calls[0][0].payload[0]
    expect(state.bcsc.appBuildHistory).toHaveLength(MAX_APP_BUILD_HISTORY)
    expect(state.bcsc.appBuildHistory[0]).toEqual(runningBuild)

    expect(storeCalls).toHaveLength(1)
    const [{ value: writtenBlob }] = storeCalls as [{ key: string; value: { appBuildHistory: unknown[] } }]
    expect(writtenBlob.appBuildHistory).toHaveLength(MAX_APP_BUILD_HISTORY)
    expect(writtenBlob.appBuildHistory[0]).toEqual(runningBuild)
  })

  it('does not re-write storage when installId is already migrated (idempotent)', async () => {
    mockStoredValues[BCLocalStorageKeys.BCSC] = { ...runningBuildBlob(), installId: 'already-migrated' }

    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)

    const state = dispatch.mock.calls[0][0].payload[0]
    expect(state.bcsc.installId).toBe('already-migrated')
    expect(storeValueForKeySpy).not.toHaveBeenCalled()
  })

  it('does not strip a persisted rateLimitRetryAt on load, and loads an older blob without it', async () => {
    const retryAt = { cardAdd: '2026-01-01T00:10:00.000Z' }
    mockStoredValues[BCLocalStorageKeys.BCSC] = { appVersion: '1.0.0', installId: 'id', rateLimitRetryAt: retryAt }

    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()
    await loadState(dispatch)
    expect(dispatch.mock.calls[0][0].payload[0].bcsc.rateLimitRetryAt).toEqual(retryAt)

    mockStoredValues[BCLocalStorageKeys.BCSC] = { appVersion: '1.0.0', installId: 'id' }
    const older = jest.fn()
    await loadState(older)
    expect(older.mock.calls[0][0].payload[0].bcsc.rateLimitRetryAt).toBeUndefined()
  })
})

describe('AppContainer TOKENS.LOAD_STATE (mediator preferences vs MEDIATOR_URL)', () => {
  const previous = 'https://mediator.example/invite?oob=previous'
  const current = 'https://mediator.example/invite?oob=current'
  const custom = 'https://mediator-dev.example/invite?oob=custom'

  let storeValueForKeySpy: jest.SpyInstance
  let storeCalls: { key: unknown; value: unknown }[]

  const loadPreferences = async () => {
    const { registrations } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    const dispatch = jest.fn()

    await loadState(dispatch)
    // The write-back is not awaited by LOAD_STATE; let its chain settle before asserting on it
    await new Promise((resolve) => setImmediate(resolve))

    return dispatch.mock.calls[0][0].payload[0].preferences
  }

  beforeEach(() => {
    mockStoredValues = { [BCLocalStorageKeys.BCSC]: runningBuildBlob() }
    storeCalls = []
    Config.MEDIATOR_URL = current
    jest
      .spyOn(PersistentStorage.prototype, 'getValueForKey')
      .mockImplementation((key: string) => Promise.resolve(mockStoredValues[key] as never))
    storeValueForKeySpy = jest
      .spyOn(PersistentStorage, 'storeValueForKey')
      .mockImplementation((key: unknown, value: unknown) => {
        storeCalls.push({ key, value: JSON.parse(JSON.stringify(value)) })
        return Promise.resolve(undefined)
      })
  })

  afterEach(() => {
    delete Config.MEDIATOR_URL
    jest.restoreAllMocks()
  })

  it('adopts MEDIATOR_URL over a persisted selection when no URL was recorded, and records both', async () => {
    mockStoredValues[LocalStorageKeys.Preferences] = { selectedMediator: previous, availableMediators: [previous] }

    const preferences = await loadPreferences()

    expect(preferences.selectedMediator).toBe(current)
    expect(preferences.availableMediators).toEqual([current])
    expect(storeCalls).toEqual([
      { key: LocalStorageKeys.Preferences, value: expect.objectContaining({ selectedMediator: current }) },
      { key: BCLocalStorageKeys.MediatorUrl, value: current },
    ])
  })

  it('keeps a mediator picked in developer mode while MEDIATOR_URL is unchanged', async () => {
    mockStoredValues[BCLocalStorageKeys.MediatorUrl] = current
    mockStoredValues[LocalStorageKeys.Preferences] = { selectedMediator: custom, availableMediators: [current, custom] }

    const preferences = await loadPreferences()

    expect(preferences.selectedMediator).toBe(custom)
    expect(preferences.availableMediators).toEqual([current, custom])
    expect(storeValueForKeySpy).not.toHaveBeenCalled()
  })

  it('moves a user on the previous default to a changed MEDIATOR_URL', async () => {
    mockStoredValues[BCLocalStorageKeys.MediatorUrl] = previous
    mockStoredValues[LocalStorageKeys.Preferences] = {
      selectedMediator: previous,
      availableMediators: [previous, custom],
    }

    const preferences = await loadPreferences()

    expect(preferences.selectedMediator).toBe(current)
    expect(preferences.availableMediators).toEqual([current, custom])
    expect(storeCalls.map(({ key }) => key)).toEqual([LocalStorageKeys.Preferences, BCLocalStorageKeys.MediatorUrl])
  })

  it('leaves the recorded URL alone when the preferences cannot be written', async () => {
    mockStoredValues[BCLocalStorageKeys.MediatorUrl] = previous
    mockStoredValues[LocalStorageKeys.Preferences] = { selectedMediator: previous, availableMediators: [previous] }
    storeValueForKeySpy.mockImplementation((key: unknown) => {
      storeCalls.push({ key, value: undefined })
      return key === LocalStorageKeys.Preferences ? Promise.reject(new Error('disk full')) : Promise.resolve(undefined)
    })

    await loadPreferences()

    expect(storeCalls.map(({ key }) => key)).toEqual([LocalStorageKeys.Preferences])
  })
})

describe('AppContainer TOKENS.LOAD_STATE (remote logging)', () => {
  const relaunch = async () => {
    const { registrations, logger } = buildContainer()
    const loadState = registrations.get(TOKENS.LOAD_STATE) as (dispatch: jest.Mock) => Promise<void>
    await loadState(jest.fn())
    return logger
  }

  it('resumes a recorded remote logging session after a relaunch, until it is cleared', async () => {
    const { result } = renderHook(() => useDeveloperSettings(), { wrapper: BasicAppContext })

    act(() => {
      result.current.recordRemoteLoggingSession(654321)
    })
    const resumed = await relaunch()
    expect(resumed.remoteLoggingEnabled).toBe(true)
    expect(resumed.sessionId).toBe(654321)

    act(() => {
      result.current.clearRemoteLoggingSession()
    })
    const cleared = await relaunch()
    expect(cleared.remoteLoggingEnabled).toBe(false)
  })
})
