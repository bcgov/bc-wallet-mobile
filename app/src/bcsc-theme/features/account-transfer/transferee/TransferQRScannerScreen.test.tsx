import * as abandonedTransferCleanupModule from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AppError, ErrorRegistry } from '@/errors'
import * as useAlertsModule from '@/hooks/useAlerts'
import { AccountSetupType, BCState, initialState } from '@/store'
import { ScanCamera, testIdWithKey, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { CommonActions, useFocusEffect } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import { createDeviceSignedJWT, getAccount } from 'react-native-bcsc-core'
import * as useRegistrationServiceModule from '../../../services/hooks/useRegistrationService'
import * as accountTransferStrategyModule from '../../qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy'
import { clearRejectedTransferCodes } from '../../qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy'
import * as pairingCodeStrategyModule from '../../qr-core/qr-code-strategies/usePairingCodeQRCodeStrategy'
import TransferQRScannerScreen from './TransferQRScannerScreen'

jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')

const mockNavigation = {
  navigate: jest.fn(),
  dispatch: jest.fn(),
  isFocused: jest.fn(() => true),
} as any

const mockVerifyAttestation = jest.fn()
const mockAuthorizeDevice = jest.fn()

jest.mock('../../../api/hooks/useApi', () => ({
  __esModule: true,
  default: jest.fn(() => ({
    registration: { updateRegistration: jest.fn() },
    authorization: { authorizeDevice: mockAuthorizeDevice },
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

  it('stays put if the user left during the login code "Verify instead" cleanup', async () => {
    const pairingCodeScannedDuringTransferAlert = jest.fn()
    jest
      .spyOn(useAlertsModule, 'useAlerts')
      .mockReturnValue({ pairingCodeScannedDuringTransferAlert } as unknown as useAlertsModule.AppAlerts)
    const pairingCodeStrategySpy = jest.spyOn(pairingCodeStrategyModule, 'usePairingCodeQRCodeStrategy')
    jest
      .spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup')
      .mockReturnValue(jest.fn().mockResolvedValue(undefined))

    render(
      <BasicAppContext>
        <TransferQRScannerScreen navigation={mockNavigation} />
      </BasicAppContext>
    )
    const onPairingCodeScanned = pairingCodeStrategySpy.mock.calls.at(-1)![0]
    act(() => onPairingCodeScanned('ABC123'))
    const [, onVerifyInstead] = pairingCodeScannedDuringTransferAlert.mock.calls[0]

    mockNavigation.isFocused.mockReturnValueOnce(false)
    await act(async () => {
      await onVerifyInstead()
    })

    expect(mockNavigation.dispatch).not.toHaveBeenCalled()
  })

  describe('when the server rejects the transfer code', () => {
    const qrUrl = (token: string) => `https://example.com/selfsetup.html?${token}`
    const rejection = () =>
      new AppError('rejected', ErrorRegistry.BAD_REQUEST, {
        cause: new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status: 400 } as any),
        track: false,
      })

    const renderScanner = () => {
      const view = render(
        <BasicAppContext
          initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, deviceCode: 'saved-device-code' } }}
        >
          <TransferQRScannerScreen navigation={mockNavigation} />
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

      return { ...view, scan, press }
    }

    const passRescanDelay = () => act(() => jest.advanceTimersByTime(1000))
    const refocus = () => act(() => jest.mocked(useFocusEffect).mock.calls.forEach(([onFocus]) => onFocus()))

    beforeEach(() => {
      // Earlier cases leave their hook spies in place
      jest.restoreAllMocks()
      clearRejectedTransferCodes()
      mockVerifyAttestation.mockRejectedValue(rejection())
      jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'id' } as any)
      jest.mocked(createDeviceSignedJWT).mockResolvedValue('jwt')
    })

    it('can scan again on return after the user left during a "Verify instead" cleanup', async () => {
      jest
        .spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup')
        .mockReturnValue(jest.fn().mockResolvedValue(undefined))
      const { scan, press, getAllByText } = renderScanner()
      await scan('left')

      mockNavigation.isFocused.mockReturnValueOnce(false)
      await press(1)
      act(() => jest.mocked(useFocusEffect).mock.calls.forEach(([onFocus]) => onFocus()))
      await scan('left')

      expect(getAllByText('Alerts.TransferCodeRejected.Title')).toHaveLength(1)
      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
    })

    it('accepts no scan after a refocus with the popup open, until "Try again"', async () => {
      const { scan, press } = renderScanner()
      await scan('expired')

      refocus()
      await scan('fresh')
      expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)

      await press(0)
      passRescanDelay()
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
      const { scan, press, getAllByText, queryByText } = renderScanner()

      await scan('expired')
      expect(getAllByText('Alerts.TransferCodeRejected.Title')).toHaveLength(1)

      await press(0)
      expect(queryByText('Alerts.TransferCodeRejected.Title')).toBeNull()
      passRescanDelay()

      await scan('expired')
      expect(getAllByText('Alerts.TransferCodeRejected.Title')).toHaveLength(1)
      expect(mockVerifyAttestation).toHaveBeenCalledTimes(1)

      await press(0)
      passRescanDelay()
      await scan('fresh')

      expect(mockVerifyAttestation).toHaveBeenCalledTimes(2)
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
    })
  })

  describe('"Verify instead" on the rejected code popup', () => {
    const transferCodeRejectedAlert = jest.fn()
    const cleanUpAbandonedTransfer = jest.fn()
    const identitySelectionReset = CommonActions.reset({
      index: 1,
      routes: [{ name: BCSCScreens.AccountSetup }, { name: BCSCScreens.IdentitySelection }],
    })

    const renderRejected = () => {
      const strategySpy = jest.spyOn(accountTransferStrategyModule, 'useAccountTransferQRCodeStrategy')
      let accountSetupType: AccountSetupType | undefined
      const SetupTypeProbe = () => {
        accountSetupType = useStore<BCState>()[0].bcsc.accountSetupType
        return null
      }
      const view = render(
        <BasicAppContext
          initialStateOverride={{ bcsc: { ...initialState.bcsc, accountSetupType: AccountSetupType.TransferAccount } }}
        >
          <TransferQRScannerScreen navigation={mockNavigation} />
          <SetupTypeProbe />
        </BasicAppContext>
      )
      return {
        savedSetupType: () => accountSetupType,
        ...view,
        reject: () => act(() => strategySpy.mock.calls.at(-1)![3].onRejected()),
        verifyInstead: () => transferCodeRejectedAlert.mock.calls.at(-1)![0](),
      }
    }

    beforeEach(() => {
      cleanUpAbandonedTransfer.mockResolvedValue(undefined)
      jest
        .spyOn(useAlertsModule, 'useAlerts')
        .mockReturnValue({ transferCodeRejectedAlert } as unknown as useAlertsModule.AppAlerts)
      jest
        .spyOn(abandonedTransferCleanupModule, 'useAbandonedTransferCleanup')
        .mockReturnValue(cleanUpAbandonedTransfer)
    })

    it('cleans up, then switches to verifying on this device, every time', async () => {
      const { reject, verifyInstead, savedSetupType } = renderRejected()

      for (const attempt of [1, 2]) {
        reject()
        await act(async () => verifyInstead())

        expect(cleanUpAbandonedTransfer).toHaveBeenCalledTimes(attempt)
        expect(mockNavigation.dispatch).toHaveBeenCalledTimes(attempt)
        expect(mockNavigation.dispatch).toHaveBeenLastCalledWith(identitySelectionReset)
      }
      expect(savedSetupType()).toBe(AccountSetupType.AddAccount)
      expect(mockNavigation.navigate).not.toHaveBeenCalled()
    })

    it('stays in the transfer if the user left the scanner during the cleanup', async () => {
      let finishCleanup!: () => void
      cleanUpAbandonedTransfer.mockImplementation(() => new Promise<void>((resolve) => (finishCleanup = resolve)))
      const { reject, verifyInstead, savedSetupType } = renderRejected()
      reject()
      act(() => {
        void verifyInstead()
      })

      mockNavigation.isFocused.mockReturnValueOnce(false)
      await act(async () => finishCleanup())

      expect(mockNavigation.dispatch).not.toHaveBeenCalled()
      expect(savedSetupType()).toBe(AccountSetupType.TransferAccount)
    })
  })

  describe('"Verify instead" after a failed scan created the device code', () => {
    const cycleRegistration = jest.fn()

    beforeEach(() => {
      // Earlier cases leave their hook spies in place
      jest.restoreAllMocks()
      clearRejectedTransferCodes()
      cycleRegistration.mockResolvedValue(undefined)
      // The test translator returns the key, which is not a locale, so dating the reminder would throw
      jest.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('today')
      jest
        .spyOn(useRegistrationServiceModule, 'useRegistrationService')
        .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
          typeof useRegistrationServiceModule.useRegistrationService
        >)
      mockAuthorizeDevice.mockResolvedValue({ device_code: 'scan-device-code', user_code: 'ABCD', expires_in: 3600 })
      mockVerifyAttestation.mockRejectedValue(
        new AppError('rejected', ErrorRegistry.BAD_REQUEST, {
          cause: new AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, { status: 400 } as any),
          track: false,
        })
      )
      jest.mocked(getAccount).mockResolvedValue({ issuer: 'https://issuer.example.com', clientID: 'id' } as any)
      jest.mocked(createDeviceSignedJWT).mockResolvedValue('jwt')
    })

    const scanRejectedCode = async () => {
      let saved!: BCState['bcscSecure']
      const SecureStateProbe = () => {
        saved = useStore<BCState>()[0].bcscSecure
        return null
      }
      const view = render(
        <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, serial: 'S12345678' } }}>
          <TransferQRScannerScreen navigation={mockNavigation} />
          <SecureStateProbe />
        </BasicAppContext>
      )
      const scan = (url: string) =>
        act(async () => {
          await view.UNSAFE_getByType(ScanCamera).props.handleCodeScan(url)
        })
      const press = (button: number) =>
        act(async () => {
          fireEvent.press(view.getByTestId(testIdWithKey(`AlertAction${button}`)))
        })
      await scan('https://example.com/selfsetup.html?expired')

      return { scan, press, savedState: () => saved }
    }

    const expectUndone = (savedState: BCState['bcscSecure']) => {
      expect(cycleRegistration).toHaveBeenCalledTimes(1)
      expect(savedState.deviceCode).toBeUndefined()
      expect(savedState.serial).toBe('S12345678')
    }

    it('undoes it from the rejected code popup', async () => {
      const { press, savedState } = await scanRejectedCode()

      await press(1)

      expectUndone(savedState())
    })

    it('undoes it from the login code popup of a later scan', async () => {
      const { scan, press, savedState } = await scanRejectedCode()
      await press(0)
      act(() => jest.advanceTimersByTime(1000))
      await scan('https://example.com/pairingqrcode.html#SKGAZZ')

      await press(1)

      expectUndone(savedState())
    })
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
