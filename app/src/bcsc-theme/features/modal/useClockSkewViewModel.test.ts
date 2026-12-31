import { AppEventCode } from '@/events/appEventCode'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { renderHook } from '@testing-library/react-native'
import { Linking, Platform } from 'react-native'
import { useClockSkewViewModel } from './useClockSkewViewModel'

jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: () => [{ error: jest.fn() }],
}))

jest.mock('@/utils/analytics/analytics-singleton', () => ({
  Analytics: {
    trackAlertDisplayEvent: jest.fn(),
    trackAlertActionEvent: jest.fn(),
  },
}))

describe('useClockSkewViewModel', () => {
  const originalOS = Platform.OS

  afterEach(() => {
    Platform.OS = originalOS
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  it('tracks the screen as the clock skew alert being displayed', () => {
    renderHook(() => useClockSkewViewModel())

    expect(Analytics.trackAlertDisplayEvent).toHaveBeenCalledWith(AppEventCode.CLOCK_SKEW_ERROR)
  })

  it('tracks opening settings as the clock skew alert action', async () => {
    jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined)
    const { result } = renderHook(() => useClockSkewViewModel())

    await result.current.handleOpenSettings()

    expect(Analytics.trackAlertActionEvent).toHaveBeenCalledWith(
      AppEventCode.CLOCK_SKEW_ERROR,
      'BCSC.Modals.ClockSkew.OpenSettingsButton'
    )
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
