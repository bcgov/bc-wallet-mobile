import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import TransferQRInformationScreen from './TransferQRInformationScreen'
import { useTransferQRInformationViewModel } from './useTransferQRInformationViewModel'

jest.mock('./useTransferQRInformationViewModel', () => ({ useTransferQRInformationViewModel: jest.fn() }))

const mockHandleGetQRCode = jest.fn()

const renderScreen = (isLoading = false) => {
  jest.mocked(useTransferQRInformationViewModel).mockReturnValue({ isLoading, handleGetQRCode: mockHandleGetQRCode })
  return render(
    <BasicAppContext>
      <TransferQRInformationScreen />
    </BasicAppContext>
  )
}

describe('TransferQRInformationScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('render matches snapshot', () => {
    const tree = renderScreen()

    expect(tree).toMatchSnapshot()
  })

  it('calls handleGetQRCode when Get QR Code is pressed', () => {
    const { getByTestId } = renderScreen()

    fireEvent.press(getByTestId(testIdWithKey(TestIds.main.transfer.getQrCode)))

    expect(mockHandleGetQRCode).toHaveBeenCalledTimes(1)
  })

  it('disables Get QR Code while loading', () => {
    const { getByTestId } = renderScreen(true)

    fireEvent.press(getByTestId(testIdWithKey(TestIds.main.transfer.getQrCode)))

    expect(mockHandleGetQRCode).not.toHaveBeenCalled()
  })
})
