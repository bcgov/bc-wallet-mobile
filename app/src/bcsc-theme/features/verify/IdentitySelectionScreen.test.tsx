import { BCSCLoadingProvider } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { useVerificationReset } from '@/bcsc-theme/hooks/useVerificationReset'
import { useRateLimit } from '@/bcsc-theme/services/hooks/useRateLimit'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { BCState, initialState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { bifoldLoggerInstance, testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import IdentitySelectionScreen from './IdentitySelectionScreen'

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

jest.mock('@/bcsc-theme/hooks/useVerificationReset', () => ({
  useVerificationReset: jest.fn(),
}))

jest.mock('@/bcsc-theme/services/hooks/useRateLimit', () => ({
  useRateLimit: jest.fn(),
}))

type BeforeRemoveListener = (event: { data: { action: { type: string } } }) => void

describe('IdentitySelection', () => {
  const mockVerificationReset = jest.fn()
  const mockGetWait = jest.fn()
  let mockNavigation: { navigate: jest.Mock; addListener: jest.Mock }
  let beforeRemove: BeforeRemoveListener | undefined

  beforeEach(() => {
    jest.clearAllMocks()
    beforeRemove = undefined
    mockVerificationReset.mockResolvedValue(true)
    mockGetWait.mockReturnValue({ type: RateLimitWaitType.None })
    jest.mocked(useRateLimit).mockReturnValue({ getWait: mockGetWait, recordRateLimit: jest.fn() })
    jest.mocked(useVerificationReset).mockReturnValue(mockVerificationReset)
    mockNavigation = {
      navigate: jest.fn(),
      addListener: jest.fn((event: string, listener: BeforeRemoveListener) => {
        if (event === 'beforeRemove') {
          beforeRemove = listener
        }
        return jest.fn()
      }),
    }
  })

  const renderScreen = (state?: Partial<BCState>) =>
    render(
      <BasicAppContext initialStateOverride={state}>
        <BCSCLoadingProvider>
          <IdentitySelectionScreen navigation={mockNavigation as never} />
        </BCSCLoadingProvider>
      </BasicAppContext>
    )

  const authorized: Partial<BCState> = {
    bcscSecure: { ...initialState.bcscSecure, deviceCode: 'device-code', userCode: 'user-code' },
  }

  it('renders correctly', () => {
    const tree = renderScreen()

    expect(tree).toMatchSnapshot()
  })

  it('resets the registration when the user pops back out after authorizing, keeping the flow mounted', async () => {
    renderScreen(authorized)

    await act(async () => {
      beforeRemove?.({ data: { action: { type: 'POP' } } })
    })

    // The pop goes ahead to the setup question, so the reset must not drop the user to Home
    expect(mockVerificationReset).toHaveBeenCalledWith({ inVerifyFlow: true })
  })

  it('does not reset on a replace (a resumed initial route walking back keeps its progress)', async () => {
    renderScreen(authorized)

    await act(async () => {
      beforeRemove?.({ data: { action: { type: 'REPLACE' } } })
    })

    expect(mockVerificationReset).not.toHaveBeenCalled()
  })

  it('does not reset when nothing was authorized yet', async () => {
    renderScreen()

    await act(async () => {
      beforeRemove?.({ data: { action: { type: 'GO_BACK' } } })
    })

    expect(mockVerificationReset).not.toHaveBeenCalled()
  })

  describe('choosing an ID', () => {
    const errorSpy = jest.spyOn(bifoldLoggerInstance, 'error').mockImplementation(() => undefined)
    const withCard: Partial<BCState> = {
      bcscSecure: { ...initialState.bcscSecure, serial: 'S00023254', birthdate: new Date(1990, 0, 31) },
    }

    beforeEach(() => {
      // clearAllMocks keeps implementations, so a rejection set by one test would leak into the next
      mockClearSerialAndBirthdate.mockReset().mockResolvedValue(undefined)
      mockUpdateCardProcess.mockReset().mockResolvedValue(undefined)
    })

    afterAll(() => {
      errorSpy.mockRestore()
    })

    const press = async (testId: string) => {
      await act(async () => {
        fireEvent.press(renderedScreen.getByTestId(testIdWithKey(testId)))
      })
    }
    let renderedScreen: ReturnType<typeof renderScreen>

    it('clears the earlier card and resets the card process before opening the scanner', async () => {
      renderedScreen = renderScreen(withCard)

      await press(TestIds.verify.identitySelection.scan)

      expect(mockClearSerialAndBirthdate).toHaveBeenCalled()
      expect(mockUpdateCardProcess).toHaveBeenCalledWith(null)
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.ScanSerial)
    })

    it('clears the card before setting the non-BCSC process, then opens the dual ID flow', async () => {
      const order: string[] = []
      mockClearSerialAndBirthdate.mockImplementation(async () => order.push('clear'))
      mockUpdateCardProcess.mockImplementation(async () => order.push('cardProcess'))
      renderedScreen = renderScreen(withCard)

      await press(TestIds.verify.identitySelection.otherId)

      expect(order).toEqual(['clear', 'cardProcess'])
      expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.DualIdentificationRequired)
    })

    it('waits for the card to be cleared before setting the card process', async () => {
      let finishClear: () => void = () => undefined
      mockClearSerialAndBirthdate.mockReturnValue(new Promise<void>((resolve) => (finishClear = resolve)))
      renderedScreen = renderScreen(withCard)

      await press(TestIds.verify.identitySelection.otherId)

      expect(mockClearSerialAndBirthdate).toHaveBeenCalledTimes(1)
      expect(mockUpdateCardProcess).not.toHaveBeenCalled()

      await act(async () => {
        finishClear()
      })

      expect(mockUpdateCardProcess).toHaveBeenCalledTimes(1)
      expect(mockUpdateCardProcess).toHaveBeenCalledWith(CardProcess.NonBCSC)
    })

    it('opens the lockout screen instead, leaving card data alone, while rate limited', async () => {
      mockGetWait.mockReturnValue({ type: RateLimitWaitType.Waiting, retryAt: new Date(), minutes: 4 })
      renderedScreen = renderScreen(withCard)

      await press(TestIds.verify.identitySelection.scan)

      expect(mockGetWait).toHaveBeenCalledWith(RateLimitedAction.CardAdd)
      expect(mockNavigation.navigate).toHaveBeenCalledTimes(1)
      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.BirthdateLockout)
      expect(mockClearSerialAndBirthdate).not.toHaveBeenCalled()
      expect(mockUpdateCardProcess).not.toHaveBeenCalled()
    })

    it.each([
      ['clear', () => mockClearSerialAndBirthdate],
      ['card process', () => mockUpdateCardProcess],
    ])('alerts and stays put when the %s write fails', async (_, failing) => {
      const error = new Error('write failed')
      failing().mockRejectedValue(error)
      renderedScreen = renderScreen(withCard)

      await press(TestIds.verify.identitySelection.scan)

      expect(mockFailedToWriteToLocalStorageAlert).toHaveBeenCalledWith(error)
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })
  })
})
