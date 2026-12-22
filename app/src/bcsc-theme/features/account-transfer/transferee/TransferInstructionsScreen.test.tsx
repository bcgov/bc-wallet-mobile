import { HelpCentreUrl } from '@/constants'
import en from '@/localization/en'
import fr from '@/localization/fr'
import ptBr from '@/localization/pt-br'
import { initialState } from '@/store'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/@react-navigation/native'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Trans } from 'react-i18next'
import { BCSCScreens } from '../../../types/navigators'
import TransferInstructionsScreen from './TransferInstructionsScreen'

describe('TransferInstructionsScreen', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const tree = render(
      <BasicAppContext>
        <TransferInstructionsScreen />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('renders four numbered steps', () => {
    const { getAllByText, getByText } = render(
      <BasicAppContext>
        <TransferInstructionsScreen />
      </BasicAppContext>
    )

    expect(getAllByText(/^\d\.$/)).toHaveLength(4)
    for (const step of [1, 2, 3, 4]) {
      expect(getByText(`BCSC.TransferInstructions.Step${step}`)).toBeTruthy()
    }
  })

  // The i18n mock renders each step as its key, so check the copy in the locale files directly.
  it.each([
    ['en', en],
    ['fr', fr],
    ['pt-br', ptBr],
  ])('has copy for all four steps in %s', (_locale, translation) => {
    const { Step1, Step2, Step3, Step4 } = translation.BCSC.TransferInstructions

    for (const copy of [Step1, Step2, Step3, Step4]) {
      expect(copy).toEqual(expect.any(String))
      expect(copy.length).toBeGreaterThan(0)
    }
  })

  it('tells people to open the app on the other device first', () => {
    expect(en.BCSC.TransferInstructions.Step1).toContain('<b>On your other device</b>')
    expect(en.BCSC.TransferInstructions.Step1).toContain('unlock')
  })

  it('navigates to QR scan screen when Scan QR Code button is pressed', () => {
    const { getByTestId } = render(
      <BasicAppContext>
        <TransferInstructionsScreen />
      </BasicAppContext>
    )

    const scanButton = getByTestId(testIdWithKey('ScanQRCode'))
    act(() => {
      fireEvent.press(scanButton)
    })
    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountQRScan)
  })

  describe('while the server makes this device wait', () => {
    const NOW = new Date('2026-01-01T00:00:00.000Z')
    const renderWaiting = () =>
      render(
        <BasicAppContext
          initialStateOverride={{
            bcsc: { ...initialState.bcsc, rateLimitRetryAt: { qrTransfer: '2026-01-01T00:20:00.000Z' } },
          }}
        >
          <TransferInstructionsScreen />
        </BasicAppContext>
      )

    beforeEach(() => {
      jest.setSystemTime(NOW)
    })

    it('replaces the steps with the wait and hides the scan button', () => {
      const { getByTestId, getByText, queryByText, queryByTestId } = renderWaiting()

      expect(getByText('BCSC.TransferInstructions.RateLimitedTitle')).toBeTruthy()
      expect(getByTestId(testIdWithKey('TransferRateLimitedMessage'))).toHaveTextContent(
        'BCSC.TransferInstructions.RateLimitedMinutes'
      )
      expect(queryByText('BCSC.TransferInstructions.Step1')).toBeNull()
      expect(queryByTestId(testIdWithKey('ScanQRCode'))).toBeNull()
    })

    // The i18n mock renders Trans as its key, so press the link elements it was given
    it.each([
      ['quick setup guide', 'quickSetup', HelpCentreUrl.QUICK_SETUP_OF_ADDITIONAL_DEVICES],
      ['contact us page', 'contactUs', HelpCentreUrl.CONTACT_US],
    ])('opens the %s in the app', (_label, component, url) => {
      const { UNSAFE_getAllByType } = renderWaiting()
      const help = UNSAFE_getAllByType(Trans).find(
        (trans) => trans.props.i18nKey === 'BCSC.TransferInstructions.RateLimitedHelp'
      )!

      act(() => help.props.components[component].props.onPress())

      expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.VerifyWebView, {
        url,
        title: expect.any(String),
      })
    })

    it('links both help pages in the copy', () => {
      const { RateLimitedHelp } = en.BCSC.TransferInstructions

      expect(RateLimitedHelp).toMatch(/<quickSetup>.+<\/quickSetup>/)
      expect(RateLimitedHelp).toMatch(/<contactUs>.+<\/contactUs>/)
    })

    it.each([
      ['en', en],
      ['fr', fr],
      ['pt-br', ptBr],
    ])('has copy for the whole wait in %s', (_locale, translation) => {
      const copy: Record<string, string> = translation.BCSC.TransferInstructions

      for (const key of [
        'RateLimitedTitle',
        'RateLimited',
        'RateLimitedTryAgainIn',
        'RateLimitedMinutes_one',
        'RateLimitedMinutes_other',
        'RateLimitedCheckQRCode',
        'RateLimitedHelp',
      ]) {
        expect(copy[key]).toEqual(expect.any(String))
      }
    })

    it('restores the steps and scanning when the wait ends', () => {
      const { getByTestId, getByText, queryByTestId } = renderWaiting()

      // The wait re-derives each minute, and each tick is scheduled after the previous render
      for (let minute = 0; minute < 20; minute++) {
        act(() => {
          jest.advanceTimersByTime(60 * 1000)
        })
      }

      expect(queryByTestId(testIdWithKey('TransferRateLimitedMessage'))).toBeNull()
      expect(getByText('BCSC.TransferInstructions.Step1')).toBeTruthy()
      expect(getByTestId(testIdWithKey('ScanQRCode'))).toBeEnabled()
    })
  })
})
