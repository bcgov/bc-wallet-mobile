import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { HelpCentreUrl } from '@/constants'
import { act, renderHook } from '@testing-library/react-native'
import { useCardScanningErrorViewModel } from './useCardScanningErrorViewModel'

const mockEnterNonBcscFlow = jest.fn()
jest.mock('./useEnterNonBcscFlow', () => ({
  useEnterNonBcscFlow: () => ({ enterNonBcscFlow: mockEnterNonBcscFlow }),
}))

describe('useCardScanningErrorViewModel', () => {
  let navigation: {
    navigate: jest.Mock
    replace: jest.Mock
    goBack: jest.Mock
    dispatch: jest.Mock
    isFocused: jest.Mock
  }

  const renderViewModel = () => renderHook(() => useCardScanningErrorViewModel(navigation as never)).result

  beforeEach(() => {
    jest.clearAllMocks()
    navigation = {
      navigate: jest.fn(),
      replace: jest.fn(),
      goBack: jest.fn(),
      dispatch: jest.fn(),
      isFocused: jest.fn().mockReturnValue(true),
    }
    mockEnterNonBcscFlow.mockResolvedValue(undefined)
  })

  it('opens the help centre to check the card', () => {
    const result = renderViewModel()

    act(() => result.current.handleCheckCard())

    expect(navigation.navigate).toHaveBeenCalledWith(BCSCScreens.VerifyWebView, {
      title: 'BCSC.Screens.HelpCentre',
      url: HelpCentreUrl.HELP_CHECK_BCSC,
    })
  })

  // Runs the reset the handler dispatched against `routeNames`, returning the resulting stack.
  const stackAfter = (routeNames: string[]) => {
    const state = {
      key: 'stack',
      index: routeNames.length - 1,
      routes: routeNames.map((name, i) => ({ key: `${name}-${i}`, name })),
    }
    const action = navigation.dispatch.mock.calls[0][0](state)
    return { names: action.payload.routes.map((route: { name: string }) => route.name), action }
  }

  describe('scan again', () => {
    it('returns to the scanner it was opened from', () => {
      const result = renderViewModel()

      act(() => result.current.handleScanAgain())

      const { names, action } = stackAfter([
        BCSCScreens.IdentitySelection,
        BCSCScreens.ScanSerial,
        BCSCScreens.CardScanningError,
      ])
      expect(names).toEqual([BCSCScreens.IdentitySelection, BCSCScreens.ScanSerial])
      expect(action.payload.index).toBe(1)
      // The scanner keeps its key, so it resets on focus instead of remounting.
      expect(action.payload.routes[1].key).toBe(`${BCSCScreens.ScanSerial}-1`)
    })

    it('drops Enter Birthdate and manual entry when opened from Enter Birthdate', () => {
      const result = renderViewModel()

      act(() => result.current.handleScanAgain())

      const { names } = stackAfter([
        BCSCScreens.IdentitySelection,
        BCSCScreens.ScanSerial,
        BCSCScreens.ManualSerial,
        BCSCScreens.EnterBirthdate,
        BCSCScreens.CardScanningError,
      ])
      expect(names).toEqual([BCSCScreens.IdentitySelection, BCSCScreens.ScanSerial])
    })

    it('opens a scanner in its own place when the stack has none', () => {
      const result = renderViewModel()

      act(() => result.current.handleScanAgain())

      const { names } = stackAfter([BCSCScreens.EnterBirthdate, BCSCScreens.CardScanningError])
      expect(names).toEqual([BCSCScreens.EnterBirthdate, BCSCScreens.ScanSerial])
    })
  })

  describe('enter manually', () => {
    it('opens manual entry above the scanner it was opened from', () => {
      const result = renderViewModel()

      act(() => result.current.handleEnterManually())

      const { names, action } = stackAfter([BCSCScreens.ScanSerial, BCSCScreens.CardScanningError])
      expect(names).toEqual([BCSCScreens.ScanSerial, BCSCScreens.ManualSerial])
      expect(action.payload.index).toBe(1)
    })

    it('opens manual entry above the scanner when opened from Enter Birthdate', () => {
      const result = renderViewModel()

      act(() => result.current.handleEnterManually())

      const { names } = stackAfter([
        BCSCScreens.ScanSerial,
        BCSCScreens.ManualSerial,
        BCSCScreens.EnterBirthdate,
        BCSCScreens.CardScanningError,
      ])
      expect(names).toEqual([BCSCScreens.ScanSerial, BCSCScreens.ManualSerial])
    })

    it('opens a scanner under manual entry when the stack has none', () => {
      const result = renderViewModel()

      act(() => result.current.handleEnterManually())

      const { names } = stackAfter([BCSCScreens.EnterBirthdate, BCSCScreens.CardScanningError])
      expect(names).toEqual([BCSCScreens.EnterBirthdate, BCSCScreens.ScanSerial, BCSCScreens.ManualSerial])
    })
  })

  it('enters the non-BCSC flow at the two-ID notice', async () => {
    const result = renderViewModel()

    await act(() => result.current.handleUseAnotherId())

    expect(mockEnterNonBcscFlow).toHaveBeenCalledWith(
      [{ name: BCSCScreens.DualIdentificationRequired }],
      'User chose to try another card'
    )
  })
})
