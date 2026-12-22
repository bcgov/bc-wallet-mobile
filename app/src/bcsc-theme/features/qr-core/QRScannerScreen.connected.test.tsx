import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AppError, ErrorRegistry } from '@/errors'
import { initialState } from '@/store'
import { ScanCamera, testIdWithKey } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import { createDeviceSignedJWT, getAccount } from 'react-native-bcsc-core'
import * as abandonedTransferCleanupModule from '../../hooks/useAbandonedTransferCleanup'
import { clearRejectedTransferCodes } from './qr-code-strategies/useAccountTransferQRCodeStrategy'
import QRScannerScreen from './QRScannerScreen'

jest.mock('@/bcsc-theme/contexts/BCSCAccountContext')
jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')
jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgent: () => ({ waitForAgent: jest.fn() }),
  useBCSCAgentSafe: () => null,
}))

const mockVerifyAttestation = jest.fn()

jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: () => ({ deviceAttestation: { verifyAttestation: mockVerifyAttestation }, token: {}, authorization: {} }),
}))

const qrUrl = (token: string) => `https://example.com/selfsetup.html?${token}`

describe('QRScannerScreen with a transfer code the server rejects', () => {
  const navigation = useNavigation() as any

  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
    clearRejectedTransferCodes()
    mockVerifyAttestation.mockRejectedValue(
      new AppError('rejected', ErrorRegistry.BAD_REQUEST, {
        cause: new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status: 400 } as any),
        track: false,
      })
    )
    jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'id' } as any)
    jest.mocked(createDeviceSignedJWT).mockResolvedValue('jwt')
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  const renderScanner = () => {
    const view = render(
      <BasicAppContext
        initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, deviceCode: 'saved-device-code' } }}
      >
        <QRScannerScreen />
      </BasicAppContext>
    )
    const scan = (token: string) =>
      act(async () => {
        await view.UNSAFE_getByType(ScanCamera).props.handleCodeScan(qrUrl(token))
      })
    const press = (button: number) =>
      act(async () => {
        fireEvent.press(view.getByTestId(testIdWithKey(`AlertAction${button}`)))
      })
    const tryAgain = async () => {
      await press(0)
      act(() => jest.advanceTimersByTime(1000))
    }

    return { ...view, scan, press, tryAgain }
  }

  const refocus = () => act(() => jest.mocked(useFocusEffect).mock.calls.forEach(([onFocus]) => onFocus()))

  it('accepts no scan after a refocus with the popup open, until "Try again"', async () => {
    const { scan, tryAgain } = renderScanner()
    await scan('expired')

    refocus()
    await scan('fresh')
    expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)

    await tryAgain()
    await scan('fresh')
    expect(mockVerifyAttestation).toHaveBeenCalledTimes(2)
  })

  it('accepts no scan after a refocus during the "Verify instead" cleanup', async () => {
    let finishCleanup!: () => void
    jest
      .spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup')
      .mockReturnValue(() => new Promise<void>((resolve) => (finishCleanup = resolve)))
    const { scan, press } = renderScanner()
    await scan('expired')
    await press(1)

    refocus()
    await scan('fresh')
    expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)

    await act(async () => finishCleanup())
    refocus()
    await scan('fresh')
    expect(mockVerifyAttestation).toHaveBeenCalledTimes(2)
  })

  it('shows one popup, resends nothing on "Try again", and sends a new code', async () => {
    const view = renderScanner()
    const { scan, tryAgain } = view

    await scan('expired')
    expect(view.getAllByText('Alerts.TransferCodeRejected.Title')).toHaveLength(1)

    await tryAgain()
    expect(view.queryByText('Alerts.TransferCodeRejected.Title')).toBeNull()

    await scan('expired')
    expect(view.getAllByText('Alerts.TransferCodeRejected.Title')).toHaveLength(1)
    expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)

    await tryAgain()
    await scan('fresh')

    expect(mockVerifyAttestation).toHaveBeenCalledTimes(2)
    expect(navigation.navigate).not.toHaveBeenCalledWith(BCSCScreens.VerificationSuccess)
    expect(navigation.navigate).not.toHaveBeenCalled()
  })
})
