import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AppError, ErrorRegistry } from '@/errors'
import { BCState, initialState } from '@/store'
import { ScanCamera, testIdWithKey, useStore } from '@bifold/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import { AxiosError } from 'axios'
import React from 'react'
import { createDeviceSignedJWT, getAccount } from 'react-native-bcsc-core'
import * as abandonedTransferCleanupModule from '../../hooks/useAbandonedTransferCleanup'
import * as useRegistrationServiceModule from '../../services/hooks/useRegistrationService'
import { clearRejectedTransferCodes } from './qr-code-strategies/useAccountTransferQRCodeStrategy'
import QRScannerScreen from './QRScannerScreen'

jest.mock('@/bcsc-theme/contexts/BCSCAccountContext')
jest.mock('@/bcsc-theme/hooks/useBCSCApiClient')
jest.mock('@/bcsc-theme/features/agent/BCSCAgentProvider', () => ({
  useBCSCAgent: () => ({ waitForAgent: jest.fn() }),
  useBCSCAgentSafe: () => null,
}))

const mockVerifyAttestation = jest.fn()
const mockAuthorizeDevice = jest.fn()
const mockDeviceToken = jest.fn()

jest.mock('@/bcsc-theme/api/hooks/useApi', () => ({
  __esModule: true,
  default: () => ({
    deviceAttestation: { verifyAttestation: mockVerifyAttestation },
    token: { deviceToken: mockDeviceToken },
    authorization: { authorizeDevice: mockAuthorizeDevice },
  }),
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

  const renderScanner = (bcscSecure: Partial<BCState['bcscSecure']> = { deviceCode: 'saved-device-code' }) => {
    let saved!: BCState['bcscSecure']
    const SecureStateProbe = () => {
      saved = useStore<BCState>()[0].bcscSecure
      return null
    }
    const view = render(
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...bcscSecure } }}>
        <QRScannerScreen />
        <SecureStateProbe />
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

    return { ...view, scan, press, tryAgain, savedState: () => saved }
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

  describe.each([
    ['nothing collected', {}],
    ['a card serial saved', { serial: 'S12345678' }],
  ])('"Verify instead" after a transfer that succeeded, with %s', (_label, collected) => {
    it('keeps the registration, the device code and the tokens', async () => {
      const cycleRegistration = jest.fn()
      jest
        .spyOn(useRegistrationServiceModule, 'useRegistrationService')
        .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
          typeof useRegistrationServiceModule.useRegistrationService
        >)
      // The test translator returns the key, which is not a locale, so dating the reminder would throw
      jest.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('today')
      mockAuthorizeDevice.mockResolvedValue({ device_code: 'scan-device-code', user_code: 'ABCD', expires_in: 3600 })
      mockVerifyAttestation.mockResolvedValueOnce({ success: true })
      mockDeviceToken.mockResolvedValue({ access_token: 'access-token', refresh_token: 'refresh-token' })

      const { scan, press, savedState } = renderScanner(collected)
      await scan('good')
      expect(savedState().refreshToken).toBe('refresh-token')

      // Back from the success screen
      refocus()
      await scan('expired')
      await press(1)

      expect(cycleRegistration).not.toHaveBeenCalled()
      expect(savedState()).toMatchObject({
        ...collected,
        deviceCode: 'scan-device-code',
        refreshToken: 'refresh-token',
        accessToken: 'access-token',
      })
    })
  })

  describe.each([
    ['a card serial', { serial: 'S12345678' }],
    ['evidence', { additionalEvidenceData: [{ metadata: [] }] }],
  ])('"Verify instead" with %s saved', (_label, collected) => {
    const cycleRegistration = jest.fn()

    beforeEach(() => {
      cycleRegistration.mockResolvedValue(undefined)
      // The test translator returns the key, which is not a locale, so dating the reminder would throw
      jest.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('today')
      jest
        .spyOn(useRegistrationServiceModule, 'useRegistrationService')
        .mockReturnValue({ cycleRegistration } as unknown as ReturnType<
          typeof useRegistrationServiceModule.useRegistrationService
        >)
      mockAuthorizeDevice.mockResolvedValue({ device_code: 'scan-device-code', user_code: 'ABCD', expires_in: 3600 })
    })

    const expectUndone = (savedState: BCState['bcscSecure']) => {
      expect(cycleRegistration).toHaveBeenCalledTimes(1)
      expect(savedState.deviceCode).toBeUndefined()
      expect(savedState).toMatchObject(collected)
    }

    it('undoes the device code the failed scan created', async () => {
      const { scan, press, savedState } = renderScanner(collected)
      await scan('expired')
      expect(savedState().deviceCode).toBe('scan-device-code')

      await press(1)

      expectUndone(savedState())
    })

    it('keeps a device code that existed before the scan', async () => {
      const { scan, press, savedState } = renderScanner({ ...collected, deviceCode: 'older-device-code' })
      await scan('expired')

      await press(1)

      expect(cycleRegistration).not.toHaveBeenCalled()
      expect(savedState().deviceCode).toBe('older-device-code')
    })

    it.each([
      ['was rejected from memory', 'expired', 1],
      ['reused the code', 'fresh', 2],
    ])('still undoes it after a second scan that %s', async (_second, token, requests) => {
      const { scan, press, tryAgain, savedState } = renderScanner(collected)
      await scan('expired')
      await tryAgain()
      await scan(token)
      expect(mockVerifyAttestation).toHaveBeenCalledTimes(requests)
      expect(mockAuthorizeDevice).toHaveBeenCalledTimes(1)

      await press(1)

      expectUndone(savedState())
    })

    it('does not cycle the registration again once it has been undone', async () => {
      const { scan, press } = renderScanner(collected)
      await scan('expired')
      await press(1)

      refocus()
      await scan('expired')
      await press(1)

      expect(cycleRegistration).toHaveBeenCalledTimes(1)
    })
  })
})
