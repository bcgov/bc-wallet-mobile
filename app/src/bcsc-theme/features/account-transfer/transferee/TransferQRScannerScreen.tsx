import QRScanner from '@/bcsc-theme/features/qr-core/QRScanner'
import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useVerificationProgress } from '@/bcsc-theme/state/verification-progress/useVerificationProgress'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { useAlerts } from '@/hooks/useAlerts'
import { AccountSetupType } from '@/store'
import { CommonActions, useFocusEffect } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { default as React, useCallback, useMemo } from 'react'
import { useAccountTransferQRCodeStrategy } from '../../qr-core/qr-code-strategies/useAccountTransferQRCodeStrategy'
import { usePairingCodeQRCodeStrategy } from '../../qr-core/qr-code-strategies/usePairingCodeQRCodeStrategy'
import { useQRScanner } from '../../qr-core/useQRScanner'
import { useTransferCodeRejectedPopup, useTransferCodeRetryProps } from '../../qr-core/useTransferCodeRejectedPopup'

type TransferQRScannerScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams>
}

/**
 * When a QR code is successfully scanned, it navigates to the VerificationSuccess screen.
 * @param props - The props for the TransferQRScannerScreen component.
 * @returns A React element that renders the QR scanner for account transfer.
 */
const TransferQRScannerScreen = ({ navigation }: TransferQRScannerScreenProps) => {
  const { updateAccountSetupType } = useVerificationProgress()
  const { pairingCodeScannedDuringTransferAlert } = useAlerts()
  const cleanUpAbandonedTransfer = useAbandonedTransferCleanup()

  const chooseAddAccount = useCallback(() => {
    updateAccountSetupType(AccountSetupType.AddAccount)
  }, [updateAccountSetupType])

  const resetToIdentitySelection = useCallback(() => {
    navigation.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [{ name: BCSCScreens.AccountSetup }, { name: BCSCScreens.IdentitySelection }],
      })
    )
  }, [navigation])

  const rejectedCodePopup = useTransferCodeRejectedPopup({
    navigation,
    onCleanedUp: chooseAddAccount,
    onVerify: resetToIdentitySelection,
  })

  const verificationSuccess = useCallback(() => {
    navigation.navigate(BCSCScreens.VerificationSuccess)
  }, [navigation])

  const onPairingCodeScanned = useCallback(() => {
    pairingCodeScannedDuringTransferAlert(
      () => {
        // action: "Try again" - back to the instructions to scan the right QR code (leaving unmounts the locked scanner)
        navigation.navigate(BCSCScreens.TransferAccountInstructions)
      },
      async () => {
        // action: "Verify instead" - a failed transfer may have authorized this device; undo it, then verify here
        await cleanUpAbandonedTransfer()
        chooseAddAccount()
        resetToIdentitySelection()
      }
    )
  }, [
    chooseAddAccount,
    cleanUpAbandonedTransfer,
    navigation,
    pairingCodeScannedDuringTransferAlert,
    resetToIdentitySelection,
  ])

  // The instructions screen shows the wait and keeps scanning off until it ends
  const onRateLimited = useCallback(() => {
    if (!navigation.isFocused()) {
      return
    }
    navigation.navigate(BCSCScreens.TransferAccountInstructions)
  }, [navigation])

  const pairingCodeStrategy = usePairingCodeQRCodeStrategy(onPairingCodeScanned)
  const accountTransferQRCodeStrategy = useAccountTransferQRCodeStrategy(
    verificationSuccess,
    undefined,
    onRateLimited,
    rejectedCodePopup.onRejected
  )

  const strategies = useMemo(
    () => [accountTransferQRCodeStrategy, pairingCodeStrategy],
    [accountTransferQRCodeStrategy, pairingCodeStrategy]
  )

  const { isProcessing, handleScan, resetLock } = useQRScanner(strategies)

  // A scan or a "Verify instead" that finished behind the help page navigated nowhere and left the lock held
  useFocusEffect(
    useCallback(() => {
      resetLock()
    }, [resetLock])
  )

  const retryProps = useTransferCodeRetryProps(rejectedCodePopup, { isProcessing, resetLock })

  return <QRScanner onScan={handleScan} {...retryProps} />
}

export default TransferQRScannerScreen
