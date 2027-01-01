import { BCSCBanner } from '@/bcsc-theme/types/banners'
import { BCDispatchAction, BCSCState, BCState } from '@/store'
import { useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, renderHook } from '@testing-library/react-native'
import React from 'react'
import { BANNER_DISMISS_DURATION_MS } from './banner-dismissal'
import { useDismissals } from './useDismissals'

// Read from the rule's table so these tests follow it when a duration changes
const UPDATE_DISMISS_MS = BANNER_DISMISS_DURATION_MS[BCSCBanner.APP_UPDATE_AVAILABLE]

const renderDismissals = (bcsc: Partial<BCSCState> = {}) =>
  renderHook(
    () => {
      const [, dispatch] = useStore<BCState>()
      return { dismissals: useDismissals(), dispatch }
    },
    {
      wrapper: ({ children }: React.PropsWithChildren) => (
        <BasicAppContext initialStateOverride={{ bcsc: bcsc as BCSCState }}>{children}</BasicAppContext>
      ),
    }
  )

describe('useDismissals', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('third-party keyboard warning', () => {
    it('is not shown on a fresh install', () => {
      const { result } = renderDismissals()

      expect(result.current.dismissals.thirdPartyKeyboardWarningShown).toBe(false)
    })

    it('reads a stored record that it was shown', () => {
      const { result } = renderDismissals({ hasDismissedThirdPartyKeyboardAlert: true })

      expect(result.current.dismissals.thirdPartyKeyboardWarningShown).toBe(true)
    })

    it('is shown once recorded', () => {
      const { result } = renderDismissals()

      act(() => result.current.dismissals.recordThirdPartyKeyboardWarningShown())

      expect(result.current.dismissals.thirdPartyKeyboardWarningShown).toBe(true)
    })

    it('is not shown after the account is cleared', () => {
      const { result } = renderDismissals({ hasDismissedThirdPartyKeyboardAlert: true })

      act(() => result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC }))

      expect(result.current.dismissals.thirdPartyKeyboardWarningShown).toBe(false)
    })
  })

  describe('banners', () => {
    const dismissAt = (time: number) => {
      jest.spyOn(Date, 'now').mockReturnValue(time)
      const rendered = renderDismissals()
      act(() => rendered.result.current.dismissals.recordBannerDismissal(BCSCBanner.APP_UPDATE_AVAILABLE))
      return rendered
    }

    it('is not dismissed by default', () => {
      const { result } = renderDismissals()

      expect(result.current.dismissals.isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000)).toBe(false)
    })

    it('stays dismissed until the duration ends', () => {
      const { result } = dismissAt(1000)
      const { isBannerDismissed } = result.current.dismissals

      expect(isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000 + UPDATE_DISMISS_MS - 1)).toBe(true)
      expect(isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000 + UPDATE_DISMISS_MS)).toBe(false)
    })

    it('leaves other banners alone', () => {
      const { result } = dismissAt(1000)

      expect(result.current.dismissals.isBannerDismissed(BCSCBanner.DEVICE_LIMIT_EXCEEDED, 1000)).toBe(false)
    })

    it('keeps an earlier dismissal when another banner is dismissed', () => {
      const { result } = dismissAt(1000)

      act(() => result.current.dismissals.recordBannerDismissal(BCSCBanner.DEVICE_LIMIT_EXCEEDED))

      expect(result.current.dismissals.isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000)).toBe(true)
      expect(result.current.dismissals.isBannerDismissed(BCSCBanner.DEVICE_LIMIT_EXCEEDED, 1000)).toBe(true)
    })

    it('extends the dismissal when the same banner is dismissed again', () => {
      const { result } = dismissAt(1000)

      jest.spyOn(Date, 'now').mockReturnValue(5000)
      act(() => result.current.dismissals.recordBannerDismissal(BCSCBanner.APP_UPDATE_AVAILABLE))

      expect(
        result.current.dismissals.isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000 + UPDATE_DISMISS_MS)
      ).toBe(true)
    })

    it('is not dismissed after the account is cleared', () => {
      const { result } = dismissAt(1000)

      act(() => result.current.dispatch({ type: BCDispatchAction.CLEAR_BCSC }))

      expect(result.current.dismissals.isBannerDismissed(BCSCBanner.APP_UPDATE_AVAILABLE, 1000)).toBe(false)
    })
  })

  it('keeps the returned object and its callbacks across an unrelated store change', () => {
    const { result } = renderDismissals()
    const before = result.current.dismissals

    act(() => result.current.dispatch({ type: BCDispatchAction.SET_VERIFICATION_SKIPPED, payload: [true] }))

    expect(result.current.dismissals).toBe(before)
    expect(result.current.dismissals.isBannerDismissed).toBe(before.isBannerDismissed)
    expect(result.current.dismissals.recordBannerDismissal).toBe(before.recordBannerDismissal)
    expect(result.current.dismissals.recordThirdPartyKeyboardWarningShown).toBe(
      before.recordThirdPartyKeyboardWarningShown
    )
  })
})
