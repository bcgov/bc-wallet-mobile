import { renderHook } from '@testing-library/react-native'
import { Linking, Platform } from 'react-native'
import { useClockSkewViewModel } from './useClockSkewViewModel'

jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: () => [{ error: jest.fn() }],
}))

describe('useClockSkewViewModel', () => {
  const originalOS = Platform.OS

  afterEach(() => {
    Platform.OS = originalOS
    jest.restoreAllMocks()
  })

  it('opens the date and time settings on Android', async () => {
    Platform.OS = 'android'
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined)
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined)
    const { result } = renderHook(() => useClockSkewViewModel())

    await result.current.handleOpenSettings()

    expect(sendIntent).toHaveBeenCalledWith('android.settings.DATE_SETTINGS')
    expect(openSettings).not.toHaveBeenCalled()
  })

  it('falls back to the app settings when the Android intent fails', async () => {
    Platform.OS = 'android'
    jest.spyOn(Linking, 'sendIntent').mockRejectedValue(new Error('no activity'))
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined)
    const { result } = renderHook(() => useClockSkewViewModel())

    await result.current.handleOpenSettings()

    expect(openSettings).toHaveBeenCalledTimes(1)
  })

  it('opens the app settings on iOS', async () => {
    Platform.OS = 'ios'
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined)
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined)
    const { result } = renderHook(() => useClockSkewViewModel())

    await result.current.handleOpenSettings()

    expect(sendIntent).not.toHaveBeenCalled()
    expect(openSettings).toHaveBeenCalledTimes(1)
  })
})
