import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import UnknownCardType from './UnknownCardTypeScreen'

const mockHandleContinue = jest.fn()
const mockHandleScanServicesCard = jest.fn()
let mockIsEntering = false
jest.mock('./useUnknownCardTypeViewModel', () => ({
  useUnknownCardTypeViewModel: () => ({
    handleContinue: mockHandleContinue,
    handleScanServicesCard: mockHandleScanServicesCard,
    isEntering: mockIsEntering,
  }),
}))

describe('UnknownCardType', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockIsEntering = false
  })

  const renderScreen = () =>
    render(
      <BasicAppContext>
        <UnknownCardType navigation={{} as never} />
      </BasicAppContext>
    )

  it('renders the copy and both buttons', () => {
    const screen = renderScreen()

    expect(screen.getByText('BCSC.UnknownCardType.Heading')).toBeTruthy()
    expect(screen.getByText('BCSC.UnknownCardType.Description')).toBeTruthy()
    expect(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.continueWithoutBcsc))).toBeTruthy()
    expect(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.scanBcsc))).toBeTruthy()
  })

  it('continues without a BC Services Card', () => {
    const screen = renderScreen()

    fireEvent.press(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.continueWithoutBcsc)))

    expect(mockHandleContinue).toHaveBeenCalledTimes(1)
    expect(mockHandleScanServicesCard).not.toHaveBeenCalled()
  })

  it('goes back to scan a BC Services Card', () => {
    const screen = renderScreen()

    fireEvent.press(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.scanBcsc)))

    expect(mockHandleScanServicesCard).toHaveBeenCalledTimes(1)
    expect(mockHandleContinue).not.toHaveBeenCalled()
  })

  it('locks both buttons while continuing', () => {
    mockIsEntering = true
    const screen = renderScreen()

    expect(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.continueWithoutBcsc))).toBeDisabled()
    expect(screen.getByTestId(testIdWithKey(TestIds.verify.unknownCardType.scanBcsc))).toBeDisabled()
  })
})
