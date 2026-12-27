import * as abandonedTransferCleanupModule from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import * as useAlertsModule from '@/hooks/useAlerts'
import { AccountSetupType, BCState, initialState } from '@/store'
import { ScanCamera, testIdWithKey, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { CommonActions, useFocusEffect } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { createDeviceSignedJWT, getAccount } from 'react-native-bcsc-core'
import * as accountTransferStrategyModule from '../../qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy'
import * as pairingCodeStrategyModule from '../../qr-core/qr-code-strategies/usePairingCodeQRCodeStrategy'
import TransferQRScannerScreen from './TransferQRScannerScreen'

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')

const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
  isFocused: jest.fn(() => true),
} as any

const mockVerifyAttestation = jest.fn()

jest.mock('../../../api/hooks/useApi', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    registration: { updateRegistration: jest.fn() },
    authorization: { authorizeDevice: jest.fn().mockResolvedValue(null) },
    deviceAttestation: { verifyAttestation: mockVerifyAttestation },
    token: {
      deviceToken: jest.fn().mockResolvedValue({
        access_token: 'mock-access-token',
        refresh_token: 'mock-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
      }),
    },
  })),
}))

describe('TransferQRScanner', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers()
    mockVerifyAttestation.mockResolvedValue({ success: true })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders correctly', () => {
    const tree = render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )

    expect(tree).toMatchSnapshot()
  })

  it('returns to the transfer instructions when the server makes this device wait', () => {
    const accountTransferStrategySpy = jest.spyOn(accountTransferStrategyModule, 'useAccountTransferQRCodeStrategy')

    render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const onRateLimited = accountTransferStrategySpy.mock.calls.at(-1)![2]
    act(() => onRateLimited())

    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountInstructions)
  })

  it('leaves navigation alone for a wait that arrives after the user left the scanner', () => {
    mockNavigation.isFocused.mockReturnValueOnce(false)
    const accountTransferStrategySpy = jest.spyOn(accountTransferStrategyModule, 'useAccountTransferQRCodeStrategy')

    render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const onRateLimited = accountTransferStrategySpy.mock.calls.at(-1)![2]
    act(() => onRateLimited())

    expect(mockNavigation.navigate).not.toHaveBeenCalled()
  })

  it('can scan again on return after a wait arrived behind another screen', async () => {
    const retryAt = new Date(Date.now() + 10 * 60 * 1000).toISOString()
    const { UNSAFE_getByType } = render(
      <BasicAppContext
        initialStateOverride={{ bcsc: { ...initialState.bcsc, rateLimitRetryAt: { qrTransfer: retryAt } } }}
      >
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const scan = () =>
      act(async () => {
        await UNSAFE_getByType(ScanCamera).props.handleCodeScan('https://example.com/selfsetup.html?token')
      })

    mockNavigation.isFocused.mockReturnValueOnce(false)
    await scan()
    expect(mockNavigation.navigate).not.toHaveBeenCalled()

    act(() => jest.mocked(useFocusEffect).mock.calls.forEach(([onFocus]) => onFocus()))
    await scan()

    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountInstructions)
  })

  it('shows the invalid QR code alert without navigating when a pairing code is scanned', () => {
    const pairingCodeScannedDuringTransferAlert = jest.fn()
    jest
      .spyOn(useAlertsModule, 'useAlerts')
      .mockReturnValue({ pairingCodeScannedDuringTransferAlert } as unknown as useAlertsModule.AppAlerts)
    const pairingCodeStrategySpy = jest.spyOn(pairingCodeStrategyModule, 'usePairingCodeQRCodeStrategy')

    render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const onPairingCodeScanned = pairingCodeStrategySpy.mock.calls.at(-1)![0]
    act(() => onPairingCodeScanned('ABC123'))

    expect(pairingCodeScannedDuringTransferAlert).toHaveBeenCalledTimes(1)
    expect(mockNavigation.dispatch).not.toHaveBeenCalled()
    expect(mockNavigation.navigate).not.toHaveBeenCalled()
  })

  it('returns to the transfer instructions on "Try again"', () => {
    const pairingCodeScannedDuringTransferAlert = jest.fn()
    jest
      .spyOn(useAlertsModule, 'useAlerts')
      .mockReturnValue({ pairingCodeScannedDuringTransferAlert } as unknown as useAlertsModule.AppAlerts)
    const pairingCodeStrategySpy = jest.spyOn(pairingCodeStrategyModule, 'usePairingCodeQRCodeStrategy')

    render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const onPairingCodeScanned = pairingCodeStrategySpy.mock.calls.at(-1)![0]
    act(() => onPairingCodeScanned('ABC123'))
    const [onTryAgain] = pairingCodeScannedDuringTransferAlert.mock.calls[0]
    act(() => onTryAgain())

    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.TransferAccountInstructions)
    expect(mockNavigation.dispatch).not.toHaveBeenCalled()
  })

  it('undoes a failed transfer\'s authorization, then switches to verifying on this device on "Verify instead"', async () => {
    const pairingCodeScannedDuringTransferAlert = jest.fn()
    jest
      .spyOn(useAlertsModule, 'useAlerts')
      .mockReturnValue({ pairingCodeScannedDuringTransferAlert } as unknown as useAlertsModule.AppAlerts)
    const pairingCodeStrategySpy = jest.spyOn(pairingCodeStrategyModule, 'usePairingCodeQRCodeStrategy')
    const cleanUpAbandonedTransfer = jest.fn().mockResolvedValue(undefined)
    jest.spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup').mockReturnValue(cleanUpAbandonedTransfer)
    // useStore can't be spied on, so read the saved choice from the real store
    let accountSetupType: AccountSetupType | undefined
    const StoreProbe = () => {
      accountSetupType = useStore<BCState>()[0].bcsc.accountSetupType
      return null
    }

    render(
      <BasicAppContext
        initialStateOverride={{ bcsc: { ...initialState.bcsc, accountSetupType: AccountSetupType.TransferAccount } }}
      >
        <TransferQRScannerScreen navigation={mockNavigation} />
        <StoreProbe />
      </BasicAppContext>
    )
    const onPairingCodeScanned = pairingCodeStrategySpy.mock.calls.at(-1)![0]
    act(() => onPairingCodeScanned('ABC123'))
    const [, onVerifyInstead] = pairingCodeScannedDuringTransferAlert.mock.calls[0]
    await act(async () => {
      await onVerifyInstead()
    })

    expect(cleanUpAbandonedTransfer).toHaveBeenCalledTimes(1)
    expect(cleanUpAbandonedTransfer.mock.invocationCallOrder[0]).toBeLessThan(
      mockNavigation.dispatch.mock.invocationCallOrder[0]
    )
    expect(accountSetupType).toBe(AccountSetupType.AddAccount)
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(
      CommonActions.reset({
        index: 1,
        routes: [{ name: BCSCScreens.AccountSetup }, { name: BCSCScreens.IdentitySelection }],
      })
    )
    expect(mockNavigation.navigate).not.toHaveBeenCalled()
  })

  describe('a refocus under the login code alert', () => {
    const cleanUpAbandonedTransfer = jest.fn()

    beforeEach(() => {
      // Earlier cases leave their hook spies in place
      jest.restoreAllMocks()
      mockVerifyAttestation.mockResolvedValue({ success: true })
      jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'id' } as any)
      jest.mocked(createDeviceSignedJWT).mockResolvedValue('jwt')
      jest
        .spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup')
        .mockReturnValue(cleanUpAbandonedTransfer)
    })

    const scanLoginCode = async () => {
      const view = render(
        <BasicAppContext
          initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, deviceCode: 'saved-device-code' } }}
        >
          <TransferQRScannerScreen navigation={mockNavigation} />
        </BasicAppContext>
      )
      const scan = (url: string) =>
        act(async () => {
          await view.UNSAFE_getByType(ScanCamera).props.handleCodeScan(url)
        })
      await scan('https://example.com/pairingqrcode.html#SKGAZZ')

      return {
        refocusAndScanTransferCode: async () => {
          act(() => jest.mocked(useFocusEffect).mock.calls.forEach(([onFocus]) => onFocus()))
          await scan('https://example.com/selfsetup.html?token')
        },
        verifyInstead: () =>
          act(async () => {
            fireEvent.press(view.getByTestId(testIdWithKey('AlertAction1')))
          }),
      }
    }

    it('submits nothing while the alert is open', async () => {
      const { refocusAndScanTransferCode } = await scanLoginCode()

      await refocusAndScanTransferCode()

      expect(mockVerifyAttestation).not.toHaveBeenCalled()
    })

    it('submits nothing during the "Verify instead" cleanup, and scans again on the next focus after it', async () => {
      let finishCleanup!: () => void
      cleanUpAbandonedTransfer.mockImplementation(() => new Promise<void>((resolve) => (finishCleanup = resolve)))
      const { refocusAndScanTransferCode, verifyInstead } = await scanLoginCode()
      await verifyInstead()

      await refocusAndScanTransferCode()
      expect(mockVerifyAttestation).not.toHaveBeenCalled()

      await act(async () => finishCleanup())
      await refocusAndScanTransferCode()
      expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)
    })
  })
})
