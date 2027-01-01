import { useBCSCAgent } from '@/bcsc-theme/features/agent/BCSCAgentProvider'
import { switchMediator } from '@/bcsc-theme/features/agent/services/mediator-service'
import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { usePushNotifications } from '@/bcsc-theme/state/push-notifications/usePushNotifications'
import { BCSCQRCoreScreens, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { activate, deactivate } from '@/utils/PushNotificationsHelper'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { act, renderHook, waitFor } from '@testing-library/react-native'
import { useConfigureMediatorViewModel } from './useConfigureMediatorViewModel'

jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider')
jest.mock('@/bcsc-theme/features/agent/services/mediator-service', () => ({
  ...jest.requireActual('@/bcsc-theme/features/agent/services/mediator-service'),
  switchMediator: jest.fn(),
}))
jest.mock('@/bcsc-theme/state/preferences/usePreferences')
jest.mock('@/bcsc-theme/state/push-notifications/usePushNotifications')
jest.mock('@/utils/PushNotificationsHelper', () => ({ activate: jest.fn(), deactivate: jest.fn() }))
const mockFailedToSwitchMediatorAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ failedToSwitchMediatorAlert: mockFailedToSwitchMediatorAlert }),
}))
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: jest.fn(),
}))
// The build's mediator is the one the picker lists first; served as both the default and the named export
jest.mock('react-native-config', () => {
  const config = { MEDIATOR_URL: 'https://mediator.example/invite?oob=current' }
  return { ...config, Config: config }
})

const current = 'https://mediator.example/invite?oob=current'
const other = 'https://mediator-dev.example/invite?oob=other'
const scanned = 'https://mediator-new.example/invite?oob=scanned'

const mockSetSelectedMediator = jest.fn()
const mockAddAvailableMediator = jest.fn()
const mockRemoveAvailableMediator = jest.fn()
const mockWaitForAgent = jest.fn()
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
const agent = { id: 'agent' }

interface Preferences {
  availableMediators?: string[]
  selectedMediator?: string
  walletLabel?: string
  pushNotificationsEnabled?: boolean
}

const setPreferences = ({ pushNotificationsEnabled = true, ...preferences }: Preferences = {}) => {
  jest
    .mocked(usePushNotifications)
    .mockReturnValue({ pushNotificationsEnabled, updatePushNotifications: jest.fn() } as never)
  jest.mocked(usePreferences).mockReturnValue({
    availableMediators: [current, other],
    selectedMediator: current,
    walletLabel: 'BC Wallet',
    setSelectedMediator: mockSetSelectedMediator,
    addAvailableMediator: mockAddAvailableMediator,
    removeAvailableMediator: mockRemoveAvailableMediator,
    ...preferences,
  } as never)
}

const callOrder = (fn: unknown) => jest.mocked(fn as jest.Mock).mock.invocationCallOrder[0]

describe('useConfigureMediatorViewModel', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(useBCSCAgent).mockReturnValue({ waitForAgent: mockWaitForAgent } as never)
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as never)
    jest.mocked(switchMediator).mockResolvedValue({ id: 'med' } as never)
    jest.mocked(activate).mockResolvedValue(undefined)
    jest.mocked(deactivate).mockResolvedValue(undefined)
    mockWaitForAgent.mockResolvedValue(agent)
    setPreferences()
  })

  it('lists the known mediators with the selected one marked and the rest removable', () => {
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    expect(result.current.mediators).toEqual([
      {
        url: current,
        label: 'https://mediator.example/invite',
        host: 'https://mediator.example/invite',
        selected: true,
        removable: false,
        removeLabel: 'BCSC.ConfigureMediator.Remove',
      },
      {
        url: other,
        label: 'https://mediator-dev.example/invite',
        host: 'https://mediator-dev.example/invite',
        selected: false,
        removable: true,
        removeLabel: 'BCSC.ConfigureMediator.Remove',
      },
    ])
    expect(result.current.switchingTo).toBeNull()
  })

  it("keeps the build's mediator and the selected one off the removable rows", () => {
    setPreferences({ availableMediators: [current, other, scanned], selectedMediator: other })
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    expect(result.current.mediators.map(({ url, removable }) => [url, removable])).toEqual([
      [current, false],
      [other, false],
      [scanned, true],
    ])
  })

  it('adds a scanned mediator invitation to the list once and consumes the scan', () => {
    renderHook(() => useConfigureMediatorViewModel(scanned))

    expect(mockAddAvailableMediator).toHaveBeenCalledTimes(1)
    expect(mockAddAvailableMediator).toHaveBeenCalledWith(scanned)
    expect(useNavigation().setParams).toHaveBeenCalledWith({ scannedMediatorUri: undefined })
  })

  it('does not add a scanned mediator back once it was removed again', () => {
    const { rerender } = renderHook(({ uri }: { uri?: string }) => useConfigureMediatorViewModel(uri), {
      initialProps: { uri: scanned },
    })
    expect(mockAddAvailableMediator).toHaveBeenCalledWith(scanned)

    // The scan lands in the list with its params consumed, then the mediator is removed
    setPreferences({ availableMediators: [current, other, scanned] })
    rerender({ uri: undefined })
    setPreferences({ availableMediators: [current, other] })
    rerender({ uri: undefined })

    expect(mockAddAvailableMediator).toHaveBeenCalledTimes(1)
  })

  it('ignores a tap on the selected mediator', async () => {
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(current))

    expect(switchMediator).not.toHaveBeenCalled()
    expect(mockSetSelectedMediator).not.toHaveBeenCalled()
  })

  it('switches the wallet under its label, persists the choice and moves the device token with it', async () => {
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(switchMediator).toHaveBeenCalledWith(agent, { mediatorUrl: other, label: 'BC Wallet' }, mockLogger)
    expect(mockSetSelectedMediator).toHaveBeenCalledWith(other)
    expect(deactivate).toHaveBeenCalledWith(agent)
    expect(activate).toHaveBeenCalledWith(agent)
    expect(callOrder(deactivate)).toBeLessThan(callOrder(switchMediator))
    expect(callOrder(switchMediator)).toBeLessThan(callOrder(activate))
    expect(mockFailedToSwitchMediatorAlert).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.switchingTo).toBeNull())
  })

  it('sends the wallet name as the label when one is set', async () => {
    setPreferences({ walletLabel: 'Work phone' })
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(switchMediator).toHaveBeenCalledWith(agent, { mediatorUrl: other, label: 'Work phone' }, mockLogger)
  })

  it('leaves push notifications alone when they are off', async () => {
    setPreferences({ pushNotificationsEnabled: false })
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(mockSetSelectedMediator).toHaveBeenCalledWith(other)
    expect(deactivate).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
  })

  it('still switches when the device token cannot be cleared first', async () => {
    jest.mocked(deactivate).mockRejectedValue(new Error('mediator unreachable'))
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(switchMediator).toHaveBeenCalledWith(agent, { mediatorUrl: other, label: 'BC Wallet' }, mockLogger)
    expect(mockSetSelectedMediator).toHaveBeenCalledWith(other)
    expect(mockLogger.warn).toHaveBeenCalled()
  })

  it('alerts, keeps the current mediator and re-registers the device token when the switch fails', async () => {
    const failure = new Error('mediation denied')
    jest.mocked(switchMediator).mockRejectedValue(failure)
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(mockFailedToSwitchMediatorAlert).toHaveBeenCalledWith(failure)
    expect(mockSetSelectedMediator).not.toHaveBeenCalled()
    expect(activate).toHaveBeenCalledWith(agent)
    expect(result.current.switchingTo).toBeNull()
  })

  it('keeps the picker locked until the device token is registered with the new mediator', async () => {
    let registered!: () => void
    jest.mocked(activate).mockImplementation(() => new Promise<void>((resolve) => (registered = resolve)))
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    act(() => {
      result.current.selectMediator(other)
    })
    await waitFor(() => expect(activate).toHaveBeenCalledWith(agent))
    expect(result.current.switchingTo).toBe(other)

    await act(async () => registered())

    expect(result.current.switchingTo).toBeNull()
  })

  it('finishes the switch when registering the device token afterwards fails', async () => {
    jest.mocked(activate).mockRejectedValue(new Error('mediator unreachable'))
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(mockSetSelectedMediator).toHaveBeenCalledWith(other)
    expect(mockLogger.warn).toHaveBeenCalled()
    expect(mockFailedToSwitchMediatorAlert).not.toHaveBeenCalled()
    expect(result.current.switchingTo).toBeNull()
  })

  it('alerts when the agent is not available', async () => {
    mockWaitForAgent.mockResolvedValue(null)
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    await act(() => result.current.selectMediator(other))

    expect(switchMediator).not.toHaveBeenCalled()
    expect(deactivate).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
    expect(mockFailedToSwitchMediatorAlert).toHaveBeenCalled()
  })

  it('removes a mediator that is not in use', () => {
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    act(() => result.current.removeMediator(other))

    expect(mockRemoveAvailableMediator).toHaveBeenCalledTimes(1)
    expect(mockRemoveAvailableMediator).toHaveBeenCalledWith(other)
  })

  it("keeps the selected mediator and the build's mediator", () => {
    setPreferences({ availableMediators: [current, other], selectedMediator: other })
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    act(() => result.current.removeMediator(other))
    act(() => result.current.removeMediator(current))

    expect(mockRemoveAvailableMediator).not.toHaveBeenCalled()
  })

  it('does not remove a mediator while a switch is in progress', async () => {
    setPreferences({ availableMediators: [current, other, scanned] })
    let registered!: () => void
    jest.mocked(activate).mockImplementation(() => new Promise<void>((resolve) => (registered = resolve)))
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    act(() => {
      result.current.selectMediator(other)
    })
    await waitFor(() => expect(result.current.switchingTo).toBe(other))
    act(() => result.current.removeMediator(scanned))

    expect(mockRemoveAvailableMediator).not.toHaveBeenCalled()

    await act(async () => registered())
  })

  it('opens the scanner to add a mediator', () => {
    const { result } = renderHook(() => useConfigureMediatorViewModel())

    act(() => result.current.scanMediator())

    expect(useNavigation().navigate).toHaveBeenCalledWith(BCSCScreens.QRCore, { screen: BCSCQRCoreScreens.Scanner })
  })
})
