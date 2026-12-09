import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import * as Bifold from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { act, renderHook } from '@testing-library/react-native'
import { useTransferQRInformationViewModel } from './useTransferQRInformationViewModel'

const mockIsDeviceActive = jest.fn()
const mockAccountTransferUnavailableAlert = jest.fn()

jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ accountTransferUnavailableAlert: mockAccountTransferUnavailableAlert }),
}))
jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: () => ({ deviceAttestation: { isDeviceActive: mockIsDeviceActive } }),
}))
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: jest.fn(),
}))

type Settle = { resolve: (value: boolean) => void; reject: (reason: Error) => void }

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }

describe('useTransferQRInformationViewModel', () => {
  const navigation = useNavigation()

  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as never)
    mockIsDeviceActive.mockResolvedValue(true)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const getQRCode = async () => {
    const { result } = renderHook(() => useTransferQRInformationViewModel())
    await act(async () => {
      await result.current.handleGetQRCode()
    })
    return result
  }

  it('starts not loading', () => {
    const { result } = renderHook(() => useTransferQRInformationViewModel())

    expect(result.current.isLoading).toBe(false)
  })

  it('is loading while the status check is pending, then clears', async () => {
    let settle!: Settle
    mockIsDeviceActive.mockReturnValue(
      new Promise<boolean>((resolve, reject) => {
        settle = { resolve, reject }
      })
    )
    const { result } = renderHook(() => useTransferQRInformationViewModel())

    let pending!: Promise<void>
    act(() => {
      pending = result.current.handleGetQRCode()
    })
    expect(result.current.isLoading).toBe(true)

    await act(async () => {
      settle.resolve(true)
      await pending
    })
    expect(result.current.isLoading).toBe(false)
  })

  it('navigates to the QR display when the mobile card is active', async () => {
    await getQRCode()

    expect(navigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountQRDisplay)
    expect(mockAccountTransferUnavailableAlert).not.toHaveBeenCalled()
  })

  it('shows the unavailable alert and stays when the mobile card is not active', async () => {
    mockIsDeviceActive.mockResolvedValue(false)

    await getQRCode()

    expect(mockAccountTransferUnavailableAlert).toHaveBeenCalledTimes(1)
    expect(navigation.navigate).not.toHaveBeenCalled()
  })

  it('logs and still navigates when the status check fails', async () => {
    const error = new Error('network')
    mockIsDeviceActive.mockRejectedValue(error)

    const result = await getQRCode()

    expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Failed to check mobile card status'), {
      error,
    })
    expect(navigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountQRDisplay)
    expect(mockAccountTransferUnavailableAlert).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)
  })

  describe('leaving the screen while the status check is pending', () => {
    it.each([
      ['active', (settle: Settle) => settle.resolve(true)],
      ['not active', (settle: Settle) => settle.resolve(false)],
      ['failed', (settle: Settle) => settle.reject(new Error('network'))],
    ])('ignores a %s result', async (_label, settleWith) => {
      let settle!: Settle
      mockIsDeviceActive.mockReturnValue(
        new Promise<boolean>((resolve, reject) => {
          settle = { resolve, reject }
        })
      )
      const { result } = renderHook(() => useTransferQRInformationViewModel())

      let pending!: Promise<void>
      act(() => {
        pending = result.current.handleGetQRCode()
      })

      jest.spyOn(navigation, 'isFocused').mockReturnValue(false)
      await act(async () => {
        settleWith(settle)
        await pending
      })

      expect(navigation.navigate).not.toHaveBeenCalled()
      expect(mockAccountTransferUnavailableAlert).not.toHaveBeenCalled()
    })
  })
})
