import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { HelpCentreUrl } from '@/constants'
import { initialState } from '@/store'
import { BasicAppContext } from '@mocks/helpers/app'
import { useFocusEffect } from '@react-navigation/native'
import { act, renderHook } from '@testing-library/react-native'
import { createElement, PropsWithChildren, useEffect } from 'react'
import { useTransferScanLockoutViewModel } from './useTransferScanLockoutViewModel'

const NOW = new Date('2026-01-01T00:00:00.000Z')

describe('useTransferScanLockoutViewModel', () => {
  const navigation = { navigate: jest.fn(), goBack: jest.fn() }
  let isFocused: boolean
  let focusEffect: () => void

  const renderViewModel = (retryAt?: string) => {
    const override = { bcsc: { ...initialState.bcsc, rateLimitRetryAt: { qrTransfer: retryAt } } }
    const wrapper = ({ children }: PropsWithChildren) =>
      createElement(BasicAppContext, { initialStateOverride: override }, children)

    return renderHook(() => useTransferScanLockoutViewModel(navigation as any), { wrapper })
  }

  const advanceMinutes = (minutes: number) => {
    // Each tick is scheduled after the previous render
    for (let minute = 0; minute < minutes; minute++) {
      act(() => {
        jest.advanceTimersByTime(60 * 1000)
      })
    }
  }

  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
    jest.setSystemTime(NOW)
    isFocused = true
    // Like React Navigation: the effect runs again when it changes, but only while the screen is focused
    jest.mocked(useFocusEffect).mockImplementation((effect) => {
      focusEffect = effect
      useEffect(() => {
        if (isFocused) {
          effect()
        }
      }, [effect])
    })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('reports the minutes left on the stored wait and stays open', () => {
    const { result } = renderViewModel('2026-01-01T00:20:00.000Z')

    expect(result.current).toMatchObject({ isWaiting: true, minutes: 20 })

    advanceMinutes(5)

    expect(result.current.minutes).toBe(15)
    expect(navigation.goBack).not.toHaveBeenCalled()
  })

  it('closes when the wait ends while focused', () => {
    const { result } = renderViewModel('2026-01-01T00:02:00.000Z')

    advanceMinutes(2)

    expect(result.current.isWaiting).toBe(false)
    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })

  it('closes on focus when the wait ended behind another screen', () => {
    renderViewModel('2026-01-01T00:02:00.000Z')
    isFocused = false

    advanceMinutes(2)
    expect(navigation.goBack).not.toHaveBeenCalled()

    act(() => focusEffect())

    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })

  it('closes at once when there is no wait', () => {
    renderViewModel()

    expect(navigation.goBack).toHaveBeenCalledTimes(1)
  })

  it('opens a help page in the main stack web view', () => {
    const { result } = renderViewModel('2026-01-01T00:20:00.000Z')

    act(() => result.current.handleOpenHelp(HelpCentreUrl.CONTACT_US, 'Contact us'))

    expect(navigation.navigate).toHaveBeenCalledWith(BCSCScreens.MainWebView, {
      url: HelpCentreUrl.CONTACT_US,
      title: 'Contact us',
    })
  })
})
