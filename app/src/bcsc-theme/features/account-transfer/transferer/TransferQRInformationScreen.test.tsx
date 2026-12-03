import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/@react-navigation/native'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { BCSCScreens } from '../../../types/navigators'
import TransferQRInformationScreen from './TransferQRInformationScreen'

const mockIsDeviceActive = jest.fn()
const mockAccountTransferUnavailableAlert = jest.fn()

jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({
    accountTransferUnavailableAlert: mockAccountTransferUnavailableAlert,
  }),
}))

jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    deviceAttestation: {
      isDeviceActive: mockIsDeviceActive,
    },
  })),
}))

describe('TransferQRInformationScreen', () => {
  let mockNavigation: any

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    mockIsDeviceActive.mockResolvedValue(true)
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  describe('Render tests', () => {
    it('render matches snapshot', () => {
      const tree = render(
        <BasicAppContext>
          <TransferQRInformationScreen />
        </BasicAppContext>
      )
      expect(tree).toMatchSnapshot()
    })
  })

  describe('Navigation tests', () => {
    const pressGetQRCode = () => {
      const { getByTestId } = render(
        <BasicAppContext>
          <TransferQRInformationScreen />
        </BasicAppContext>
      )
      act(() => {
        fireEvent.press(getByTestId(testIdWithKey('GetQRCodeButton')))
      })
    }

    it('Get QR Code navigates when the mobile card is active', async () => {
      pressGetQRCode()
      await waitFor(() => {
        expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountQRDisplay)
      })
      expect(mockAccountTransferUnavailableAlert).not.toHaveBeenCalled()
    })

    it('Get QR Code shows the unavailable alert and does not navigate when the mobile card is not active', async () => {
      mockIsDeviceActive.mockResolvedValue(false)
      pressGetQRCode()
      await waitFor(() => {
        expect(mockAccountTransferUnavailableAlert).toHaveBeenCalledTimes(1)
      })
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('Get QR Code still navigates when the status check fails', async () => {
      mockIsDeviceActive.mockRejectedValue(new Error('network'))
      pressGetQRCode()
      await waitFor(() => {
        expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountQRDisplay)
      })
      expect(mockAccountTransferUnavailableAlert).not.toHaveBeenCalled()
    })
  })
})
