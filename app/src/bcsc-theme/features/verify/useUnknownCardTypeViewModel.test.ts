import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { popToThenPush } from '@/bcsc-theme/utils/pop-to-then-navigate'
import * as Bifold from '@bifold/core'
import { act, renderHook } from '@testing-library/react-native'
import { useUnknownCardTypeViewModel } from './useUnknownCardTypeViewModel'

const mockUpdateCardProcess = jest.fn()
const mockClearSerialAndBirthdate = jest.fn()
jest.mock('@/bcsc-theme/state/card-info/useCardInfo', () => ({
  useCardInfo: () => ({
    updateCardProcess: mockUpdateCardProcess,
    clearSerialAndBirthdate: mockClearSerialAndBirthdate,
  }),
}))
const mockFailedToWriteToLocalStorageAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ failedToWriteToLocalStorageAlert: mockFailedToWriteToLocalStorageAlert }),
}))
jest.mock('@/bcsc-theme/utils/pop-to-then-navigate', () => ({ popToThenPush: jest.fn() }))
jest.mock('@bifold/core', () => ({
  ...jest.requireActual('@bifold/core'),
  useServices: jest.fn(),
}))

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }

describe('useUnknownCardTypeViewModel', () => {
  let navigation: { goBack: jest.Mock; dispatch: jest.Mock; isFocused: jest.Mock }

  const renderViewModel = () => renderHook(() => useUnknownCardTypeViewModel(navigation as never)).result

  beforeEach(() => {
    jest.clearAllMocks()
    navigation = { goBack: jest.fn(), dispatch: jest.fn(), isFocused: jest.fn().mockReturnValue(true) }
    jest.mocked(Bifold.useServices).mockReturnValue([mockLogger] as never)
    mockUpdateCardProcess.mockResolvedValue(undefined)
    mockClearSerialAndBirthdate.mockResolvedValue(undefined)
  })

  describe('handleContinue', () => {
    it('enters the non-BCSC flow at its two-ID explanation, with IdentitySelection behind it', async () => {
      const result = renderViewModel()

      await act(() => result.current.handleContinue())

      expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
      expect(popToThenPush).toHaveBeenCalledWith(navigation, BCSCScreens.IdentitySelection, [
        { name: BCSCScreens.DualIdentificationRequired },
      ])
    })

    it('sets the card process before navigating', async () => {
      const result = renderViewModel()

      await act(() => result.current.handleContinue())

      expect(mockUpdateCardProcess.mock.invocationCallOrder[0]).toBeLessThan(
        jest.mocked(popToThenPush).mock.invocationCallOrder[0]
      )
    })

    it('asks for the scanned card data to be cleared, then sets the card process', async () => {
      const result = renderViewModel()

      await act(() => result.current.handleContinue())

      expect(mockClearSerialAndBirthdate).toHaveBeenCalledTimes(1)
      expect(mockClearSerialAndBirthdate.mock.invocationCallOrder[0]).toBeLessThan(
        mockUpdateCardProcess.mock.invocationCallOrder[0]
      )
    })

    it('navigates once, however often it is pressed', async () => {
      const result = renderViewModel()

      await act(async () => {
        await Promise.all([result.current.handleContinue(), result.current.handleContinue()])
      })

      expect(mockUpdateCardProcess).toHaveBeenCalledTimes(1)
      expect(popToThenPush).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['setting the card process', () => mockUpdateCardProcess],
      ['clearing scanned card data', () => mockClearSerialAndBirthdate],
    ])('alerts and stays put when %s fails, then allows a retry', async (_, failing) => {
      const error = new Error('write failed')
      failing().mockRejectedValueOnce(error)
      const result = renderViewModel()

      await act(() => result.current.handleContinue())

      expect(mockFailedToWriteToLocalStorageAlert).toHaveBeenCalledWith(error)
      expect(mockLogger.error).toHaveBeenCalledWith(expect.any(String), error)
      expect(popToThenPush).not.toHaveBeenCalled()

      await act(() => result.current.handleContinue())

      expect(popToThenPush).toHaveBeenCalledTimes(1)
    })
  })

  describe('handleScanServicesCard', () => {
    it('goes back to the scanner, removing this screen from the stack', () => {
      const result = renderViewModel()

      act(() => result.current.handleScanServicesCard())

      expect(navigation.goBack).toHaveBeenCalledTimes(1)
    })
  })
})
