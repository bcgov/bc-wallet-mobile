import { useCardStatus } from '@/bcsc-theme/hooks/useCardStatus'
import { BCSCQRCoreScreens, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { AccountSetupType } from '@/store'
import { useFocusEffect } from '@react-navigation/native'
import { act, render } from '@testing-library/react-native'
import React from 'react'

import { useAccountTransferQRCodeStrategy } from './qr-code-strategies/useAccountTransferQRCodeStrategy'
import { useDidCommOobQRCodeStrategy } from './qr-code-strategies/useDidCommOobQRCodeStrategy'
import { usePairingCodeQRCodeStrategy } from './qr-code-strategies/usePairingCodeQRCodeStrategy'
import QRScanner from './QRScanner'
import QRScannerScreen from './QRScannerScreen'

const mockNavigate = jest.fn()
const mockParentNavigate = jest.fn()
const mockParentReplace = jest.fn()
const mockIsFocused = jest.fn(() => true)

const mockTransferCodeRejectedAlert = jest.fn()
const mockCleanUpAbandonedTransfer = jest.fn()
const mockUpdateAccountSetupType = jest.fn()
let mockAccountSetupType: string | undefined

jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: () => ({ transferCodeRejectedAlert: mockTransferCodeRejectedAlert }),
}))
jest.mock('@/bcsc-theme/hooks/useAbandonedTransferCleanup', () => ({
  useAbandonedTransferCleanup: () => mockCleanUpAbandonedTransfer,
}))
jest.mock('@/bcsc-theme/state/verification-progress/useVerificationProgress', () => ({
  useVerificationProgress: () => ({
    accountSetupType: mockAccountSetupType,
    updateAccountSetupType: mockUpdateAccountSetupType,
  }),
}))
// Only the setup type enum is needed, and the real module pulls in the app store
jest.mock('@/store', () => ({ AccountSetupType: { AddAccount: 'add', TransferAccount: 'transfer' } }))
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
jest.mock('@bifold/core', () => ({
  Screens: {},
  TOKENS: { UTIL_LOGGER: 'UTIL_LOGGER' },
  useServices: () => [{ warn: jest.fn() }],
}))
jest.mock('@/contexts/ErrorAlertContext', () => {
  const emitErrorModal = jest.fn()
  return { useErrorAlert: () => ({ emitErrorModal, isErrorModalVisible: false }) }
})
// Stable across renders like the real navigation object, so callbacks only change when their other deps do
const mockNavigation = {
  navigate: mockNavigate,
  getParent: () => ({ navigate: mockParentNavigate, replace: mockParentReplace }),
  isFocused: () => mockIsFocused(),
}
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useNavigation: () => mockNavigation,
}))
// The real hook pulls in the navigation stack; a verified, unexpired card is the default for every test
jest.mock('@/bcsc-theme/hooks/useCardStatus', () => ({
  useCardStatus: jest.fn(() => ({ isVerified: true, isExpired: false })),
}))
jest.mock('./QRScanner', () => jest.fn(() => null))
jest.mock('./qr-code-strategies/usePairingCodeQRCodeStrategy', () => ({ usePairingCodeQRCodeStrategy: jest.fn() }))
jest.mock('./qr-code-strategies/useAccountTransferQRCodeStrategy', () => ({
  useAccountTransferQRCodeStrategy: jest.fn(),
}))
jest.mock('./qr-code-strategies/useDidCommOobQRCodeStrategy', () => ({ useDidCommOobQRCodeStrategy: jest.fn() }))

const mockQRScanner = QRScanner as unknown as jest.Mock
const mockUseCardStatus = useCardStatus as jest.Mock
const mockUseFocusEffect = useFocusEffect as jest.Mock

const latestProps = () => mockQRScanner.mock.calls.at(-1)![0]
const focus = () => act(() => (mockUseFocusEffect.mock.calls.at(-1)![0] as () => void)())

describe('QRScannerScreen', () => {
  let pairingHandle: jest.Mock
  let onPairingCodeFound: (code: string) => void
  let onTransferSuccess: () => void
  let onAlreadyVerified: () => void
  let onRateLimited: () => void
  let onRejected: () => void
  let onConnectionFound: (id: string) => void
  let onMediatorInvitation: (uri: string) => void

  beforeEach(() => {
    jest.clearAllMocks()
    mockAccountSetupType = undefined
    mockCleanUpAbandonedTransfer.mockResolvedValue(undefined)
    pairingHandle = jest.fn().mockResolvedValue(undefined)
    ;(usePairingCodeQRCodeStrategy as jest.Mock).mockImplementation((cb) => {
      onPairingCodeFound = cb
      return { matches: (u: string) => u === 'pairing', handle: pairingHandle }
    })
    ;(useAccountTransferQRCodeStrategy as jest.Mock).mockImplementation(
      (success, verified, rateLimited, rejectedCode) => {
        onRejected = rejectedCode.onRejected
        onTransferSuccess = success
        onAlreadyVerified = verified
        onRateLimited = rateLimited
        return { matches: () => false, handle: jest.fn() }
      }
    )
    ;(useDidCommOobQRCodeStrategy as jest.Mock).mockImplementation((cb, options) => {
      onConnectionFound = cb
      onMediatorInvitation = options.onMediatorInvitation
      return { matches: () => false, handle: jest.fn() }
    })
  })

  it('navigates to the pairing code tab when a pairing code is found', () => {
    render(<QRScannerScreen />)
    onPairingCodeFound('ABC123')
    expect(mockNavigate).toHaveBeenCalledWith(BCSCQRCoreScreens.PairingCode, { pairingCode: 'ABC123' })
    expect(mockParentNavigate).not.toHaveBeenCalled()
  })

  it('sends an expired card to reverify instead of the pairing code tab', () => {
    mockUseCardStatus.mockReturnValueOnce({ isVerified: true, isExpired: true })

    render(<QRScannerScreen />)
    onPairingCodeFound('ABC123')

    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.ReverifyAccount, { isExpired: true })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('sends an unverified user to the verify prompt instead of the pairing code tab', () => {
    mockUseCardStatus.mockReturnValueOnce({ isVerified: false, isExpired: false })

    render(<QRScannerScreen />)
    onPairingCodeFound('ABC123')

    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.MainVerifyPrompt)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('sends a card that is both expired and unverified to reverify, not the verify prompt', () => {
    mockUseCardStatus.mockReturnValueOnce({ isVerified: false, isExpired: true })

    render(<QRScannerScreen />)
    onPairingCodeFound('ABC123')

    expect(mockParentNavigate).toHaveBeenCalledTimes(1)
    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.ReverifyAccount, { isExpired: true })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('uses the current card status after it changes, not the status from the first render', () => {
    mockUseCardStatus.mockReturnValueOnce({ isVerified: false, isExpired: false })

    const { rerender } = render(<QRScannerScreen />)
    // Falls back to the verified default, as when verification completes while the scanner is mounted
    rerender(<QRScannerScreen />)
    onPairingCodeFound('ABC123')

    expect(mockNavigate).toHaveBeenCalledWith(BCSCQRCoreScreens.PairingCode, { pairingCode: 'ABC123' })
    expect(mockParentNavigate).not.toHaveBeenCalled()
  })

  it('navigates the parent stack on account transfer success and already verified', () => {
    render(<QRScannerScreen />)
    onTransferSuccess()
    onAlreadyVerified()
    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.VerificationSuccess)
    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.AlreadyVerifiedSuccess)
  })

  it('replaces the scanner with the lockout screen when the server makes this device wait', () => {
    render(<QRScannerScreen />)
    onRateLimited()

    expect(mockParentReplace).toHaveBeenCalledWith(BCSCScreens.TransferScanLockout)
    expect(mockParentNavigate).not.toHaveBeenCalled()
  })

  it('leaves navigation alone for a wait that arrives after the user left the scanner', () => {
    mockIsFocused.mockReturnValueOnce(false)

    render(<QRScannerScreen />)
    onRateLimited()

    expect(mockParentReplace).not.toHaveBeenCalled()
  })

  describe('rejected transfer code', () => {
    const verifyInstead = () => mockTransferCodeRejectedAlert.mock.calls.at(-1)![0] as () => Promise<void>
    const holdCleanup = () => {
      let finish!: () => void
      mockCleanUpAbandonedTransfer.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
      return () => act(async () => finish())
    }

    it('raises the alert, and restarts the camera once it closes', () => {
      render(<QRScannerScreen />)
      act(() => onRejected())

      expect(mockTransferCodeRejectedAlert).toHaveBeenCalledTimes(1)
      expect(latestProps().restartAfterAlert).toBe(true)
    })

    it('keeps the focus effect the same, and the lock held, while the popup and its cleanup are up', async () => {
      const finishCleanup = holdCleanup()
      render(<QRScannerScreen />)
      const focusEffect = mockUseFocusEffect.mock.calls.at(-1)![0]
      await act(async () => latestProps().onScan('pairing'))

      act(() => onRejected())
      focus()
      await act(async () => latestProps().onScan('pairing'))
      act(() => {
        void verifyInstead()()
      })
      focus()
      await act(async () => latestProps().onScan('pairing'))

      expect(pairingHandle).toHaveBeenCalledTimes(1)
      expect(mockUseFocusEffect.mock.calls.at(-1)![0]).toBe(focusEffect)

      await finishCleanup()
      focus()
      await act(async () => latestProps().onScan('pairing'))
      expect(pairingHandle).toHaveBeenCalledTimes(2)
    })

    it('releases the scan lock on restart', async () => {
      render(<QRScannerScreen />)
      await act(async () => latestProps().onScan('pairing'))
      act(() => onRejected())

      act(() => latestProps().onRestart())
      await act(async () => latestProps().onScan('pairing'))

      expect(latestProps().restartAfterAlert).toBe(false)
      expect(pairingHandle).toHaveBeenCalledTimes(2)
    })

    it('shows loading through the cleanup, then opens the verify prompt, every time', async () => {
      render(<QRScannerScreen />)

      for (const attempt of [1, 2]) {
        const finishCleanup = holdCleanup()
        act(() => onRejected())
        act(() => {
          void verifyInstead()()
        })

        expect(latestProps()).toMatchObject({ isProcessing: true, restartAfterAlert: false })
        expect(mockParentNavigate).toHaveBeenCalledTimes(attempt - 1)

        await finishCleanup()

        expect(latestProps().isProcessing).toBe(false)
        expect(mockParentNavigate).toHaveBeenCalledTimes(attempt)
        expect(mockParentNavigate).toHaveBeenLastCalledWith(BCSCScreens.MainVerifyPrompt)
      }
      expect(mockCleanUpAbandonedTransfer).toHaveBeenCalledTimes(2)
    })

    it('does not navigate if the user left the scanner during the cleanup', async () => {
      mockAccountSetupType = AccountSetupType.TransferAccount
      const finishCleanup = holdCleanup()
      render(<QRScannerScreen />)
      act(() => onRejected())
      act(() => {
        void verifyInstead()()
      })

      mockIsFocused.mockReturnValueOnce(false)
      await finishCleanup()

      expect(mockParentNavigate).not.toHaveBeenCalled()
      expect(mockUpdateAccountSetupType).toHaveBeenCalledWith(AccountSetupType.AddAccount)
    })

    it('replaces a saved transfer choice, after the cleanup', async () => {
      mockAccountSetupType = AccountSetupType.TransferAccount
      render(<QRScannerScreen />)
      act(() => onRejected())

      await act(async () => verifyInstead()())

      expect(mockUpdateAccountSetupType).toHaveBeenCalledWith(AccountSetupType.AddAccount)
      expect(mockCleanUpAbandonedTransfer.mock.invocationCallOrder[0]).toBeLessThan(
        mockUpdateAccountSetupType.mock.invocationCallOrder[0]
      )
    })

    it.each([
      ['no', undefined],
      ['an add-account', AccountSetupType.AddAccount],
    ])('leaves %s setup choice alone', async (_label, setupType) => {
      mockAccountSetupType = setupType
      render(<QRScannerScreen />)
      act(() => onRejected())

      await act(async () => verifyInstead()())

      expect(mockUpdateAccountSetupType).not.toHaveBeenCalled()
    })

    it('shows nothing once the user has left the scanner', () => {
      render(<QRScannerScreen />)
      mockIsFocused.mockReturnValueOnce(false)

      act(() => onRejected())

      expect(mockTransferCodeRejectedAlert).not.toHaveBeenCalled()
      expect(latestProps().restartAfterAlert).toBe(false)
    })
  })

  it('navigates the parent stack to the connection screen when a connection is found', () => {
    render(<QRScannerScreen />)
    onConnectionFound('oob-1')
    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.ConnectionLoading, { oobRecordId: 'oob-1' })
  })

  it('navigates the parent stack to the mediator picker with a scanned mediator invitation', () => {
    render(<QRScannerScreen />)
    onMediatorInvitation('https://mediator.example/invite?oob=abc')
    expect(mockParentNavigate).toHaveBeenCalledWith(BCSCScreens.ConfigureMediator, {
      scannedMediatorUri: 'https://mediator.example/invite?oob=abc',
    })
  })

  it('releases the scan lock on refocus after a completed scan', async () => {
    render(<QRScannerScreen />)

    await act(async () => latestProps().onScan('pairing'))
    await act(async () => latestProps().onScan('pairing'))
    expect(pairingHandle).toHaveBeenCalledTimes(1) // locked after success

    focus()
    await act(async () => latestProps().onScan('pairing'))
    expect(pairingHandle).toHaveBeenCalledTimes(2)
  })

  it('does not release the lock when refocused while a scan is still running', async () => {
    let finish!: () => void
    pairingHandle.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
    render(<QRScannerScreen />)

    act(() => {
      latestProps().onScan('pairing')
    })
    focus()
    await act(async () => latestProps().onScan('pairing'))
    expect(pairingHandle).toHaveBeenCalledTimes(1)

    await act(async () => finish())
  })

  // The OOB strategy matches every http(s) URL, so it must stay after the more specific strategies.
  describe('strategy order', () => {
    const PAIRING_URL = 'https://example.com/pair#ABC123'
    const TRANSFER_URL = 'https://example.com/transfer'
    const OTHER_URL = 'https://example.com/invite'

    const mockOverlappingStrategies = () => {
      const handles = { pairing: jest.fn(), transfer: jest.fn(), oob: jest.fn() }
      ;(usePairingCodeQRCodeStrategy as jest.Mock).mockReturnValue({
        matches: (u: string) => u === PAIRING_URL,
        handle: handles.pairing,
      })
      ;(useAccountTransferQRCodeStrategy as jest.Mock).mockReturnValue({
        matches: (u: string) => u === TRANSFER_URL,
        handle: handles.transfer,
      })
      ;(useDidCommOobQRCodeStrategy as jest.Mock).mockReturnValue({
        matches: (u: string) => u.startsWith('https://'),
        handle: handles.oob,
      })
      return handles
    }

    it('routes a pairing code URL to the pairing strategy, not the OOB strategy', async () => {
      const handles = mockOverlappingStrategies()
      render(<QRScannerScreen />)

      await act(async () => latestProps().onScan(PAIRING_URL))

      expect(handles.pairing).toHaveBeenCalledWith(PAIRING_URL)
      expect(handles.oob).not.toHaveBeenCalled()
    })

    it('routes an account transfer URL to the transfer strategy, not the OOB strategy', async () => {
      const handles = mockOverlappingStrategies()
      render(<QRScannerScreen />)

      await act(async () => latestProps().onScan(TRANSFER_URL))

      expect(handles.transfer).toHaveBeenCalledWith(TRANSFER_URL)
      expect(handles.oob).not.toHaveBeenCalled()
    })

    it('routes any other URL to the OOB strategy', async () => {
      const handles = mockOverlappingStrategies()
      render(<QRScannerScreen />)

      await act(async () => latestProps().onScan(OTHER_URL))

      expect(handles.oob).toHaveBeenCalledWith(OTHER_URL)
      expect(handles.pairing).not.toHaveBeenCalled()
      expect(handles.transfer).not.toHaveBeenCalled()
    })
  })
})
