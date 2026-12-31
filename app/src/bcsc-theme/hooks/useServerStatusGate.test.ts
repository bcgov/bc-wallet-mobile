import { useNavigation } from '@mocks/@react-navigation/native'
import { act, renderHook } from '@testing-library/react-native'
import { useServerStatusGate } from './useServerStatusGate'

const mockUseServerStatus = jest.fn()
jest.mock('../contexts/ServerStatusContext', () => ({
  useServerStatus: () => mockUseServerStatus(),
}))

const PENDING = { isAvailable: true, hasChecked: false }

describe('useServerStatusGate', () => {
  const onKnown = jest.fn()
  const renderGate = () => renderHook(() => useServerStatusGate(onKnown))

  beforeEach(() => {
    jest.clearAllMocks()
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it.each([
    ['available', true, true],
    ['down', false, false],
    ['unknown after a failed check', null, false],
  ])('runs at once when IAS is %s', (_label, isAvailable, expected) => {
    mockUseServerStatus.mockReturnValue({ isAvailable, hasChecked: true })
    const { result } = renderGate()

    act(() => result.current.runWhenKnown())

    expect(onKnown).toHaveBeenCalledTimes(1)
    expect(onKnown).toHaveBeenCalledWith(expected)
    expect(result.current.isWaiting).toBe(false)
  })

  it.each([
    ['available', true, true],
    ['down', false, false],
    ['unknown, as the check failed', null, false],
  ])('waits for the first status, then runs once when IAS is %s', (_label, isAvailable, expected) => {
    mockUseServerStatus.mockReturnValue(PENDING)
    const { result, rerender } = renderGate()

    act(() => result.current.runWhenKnown())
    expect(result.current.isWaiting).toBe(true)
    expect(onKnown).not.toHaveBeenCalled()

    mockUseServerStatus.mockReturnValue({ isAvailable, hasChecked: true })
    rerender({})
    rerender({})

    expect(result.current.isWaiting).toBe(false)
    expect(onKnown).toHaveBeenCalledTimes(1)
    expect(onKnown).toHaveBeenCalledWith(expected)
  })

  it('does nothing when the status arrives without a press', () => {
    mockUseServerStatus.mockReturnValue(PENDING)
    const { rerender } = renderGate()

    mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: true })
    rerender({})

    expect(onKnown).not.toHaveBeenCalled()
  })

  it('drops the action when the user has left the screen by the time the status arrives', () => {
    jest.spyOn(useNavigation(), 'isFocused').mockReturnValue(false)
    mockUseServerStatus.mockReturnValue(PENDING)
    const { result, rerender } = renderGate()
    act(() => result.current.runWhenKnown())

    mockUseServerStatus.mockReturnValue({ isAvailable: true, hasChecked: true })
    rerender({})

    expect(result.current.isWaiting).toBe(false)
    expect(onKnown).not.toHaveBeenCalled()
  })
})
