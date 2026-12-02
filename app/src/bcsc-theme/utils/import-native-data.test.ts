import { importNativeData, loadNativeSavedServices } from '@/bcsc-theme/utils/import-native-data'
import { MockLogger } from '@bifold/core'
import { getSavedServices } from 'react-native-bcsc-core'
import { ZodError } from 'zod'

describe('loadNativeSavedServices', () => {
  it('returns the client ref IDs of the bookmarked services only', async () => {
    jest.mocked(getSavedServices).mockResolvedValueOnce([
      { clientRefId: 'bookmarked', bookmarked: true, clientName: 'Bookmarked' },
      { clientRefId: 'not-bookmarked', bookmarked: false },
    ])

    await expect(loadNativeSavedServices(new MockLogger())).resolves.toEqual(['bookmarked'])
  })

  it('skips malformed entries and keeps the valid ones', async () => {
    jest
      .mocked(getSavedServices)
      .mockResolvedValueOnce([
        { clientRefId: 'valid', bookmarked: true },
        { clientRefId: '', bookmarked: true },
        { clientRefId: 'no-bookmark-flag' },
        null,
      ] as never)

    await expect(loadNativeSavedServices(new MockLogger())).resolves.toEqual(['valid'])
  })

  it('returns an empty list when there are no saved services', async () => {
    jest.mocked(getSavedServices).mockResolvedValueOnce([])

    await expect(loadNativeSavedServices(new MockLogger())).resolves.toEqual([])
  })

  it('logs and returns null when the response is not a list', async () => {
    const logger = new MockLogger()
    const errorSpy = jest.spyOn(logger, 'error')
    jest.mocked(getSavedServices).mockResolvedValueOnce({ clientRefId: 'not-a-list' } as never)

    await expect(loadNativeSavedServices(logger)).resolves.toBeNull()
    expect(errorSpy).toHaveBeenCalledWith(
      '[loadNativeSavedServices] Failed to load native saved services',
      expect.any(ZodError)
    )
  })

  it('logs and returns null when the native read fails', async () => {
    const logger = new MockLogger()
    const errorSpy = jest.spyOn(logger, 'error')
    const readError = new Error('read failed')
    jest.mocked(getSavedServices).mockRejectedValueOnce(readError)

    await expect(loadNativeSavedServices(logger)).resolves.toBeNull()
    expect(errorSpy).toHaveBeenCalledWith('[loadNativeSavedServices] Failed to load native saved services', readError)
  })
})

describe('importNativeData', () => {
  it('imports the bookmarked services and records the flag on an install that has never imported', async () => {
    jest.mocked(getSavedServices).mockResolvedValueOnce([{ clientRefId: 'service-1', bookmarked: true }])
    // Older installs persisted neither field
    const state = {} as Parameters<typeof importNativeData>[0]

    await expect(importNativeData(state, new MockLogger())).resolves.toBe(true)
    expect(state).toEqual({ mergedNativeFlags: ['SavedServices'], savedServices: ['service-1'] })
  })

  it('records the flag even when the previous app had no saved services', async () => {
    jest.mocked(getSavedServices).mockResolvedValueOnce([])
    const state = { mergedNativeFlags: [], savedServices: [] }

    await expect(importNativeData(state, new MockLogger())).resolves.toBe(true)
    expect(state).toEqual({ mergedNativeFlags: ['SavedServices'], savedServices: [] })
  })

  it('skips the native read and leaves the state alone once the flag is recorded', async () => {
    const state = { mergedNativeFlags: ['SavedServices' as const], savedServices: ['kept'] }

    await expect(importNativeData(state, new MockLogger())).resolves.toBe(false)
    expect(getSavedServices).not.toHaveBeenCalled()
    expect(state).toEqual({ mergedNativeFlags: ['SavedServices'], savedServices: ['kept'] })
  })

  it('leaves the flag unset after a failed read so the import is retried next launch', async () => {
    jest.mocked(getSavedServices).mockRejectedValueOnce(new Error('read failed'))
    const state = { mergedNativeFlags: [], savedServices: ['kept'] }

    await expect(importNativeData(state, new MockLogger())).resolves.toBe(false)
    expect(state).toEqual({ mergedNativeFlags: [], savedServices: ['kept'] })
  })

  it('removes duplicate flags without counting it as an import', async () => {
    const state = {
      mergedNativeFlags: ['SavedServices' as const, 'SavedServices' as const],
      savedServices: [],
    }

    await expect(importNativeData(state, new MockLogger())).resolves.toBe(false)
    expect(state.mergedNativeFlags).toEqual(['SavedServices'])
  })
})
