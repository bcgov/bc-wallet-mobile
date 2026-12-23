import QRScanner from '@/bcsc-theme/features/qr-core/QRScanner'
import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useVerificationProgress } from '@/bcsc-theme/state/verification-progress/useVerificationProgress'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { useAlerts } from '@/hooks/useAlerts'
import { AccountSetupType } from '@/store'
import { CommonActions, useFocusEffect } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { default as React, useCallback, useMemo, useRef } from 'react'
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
  // Held under the login code alert and its cleanup: a refocus would let the camera submit codes the user can't see
  const holdsScanLockRef = useRef(false)

  // Save the choice only with the reset: a user who left is still in the transfer, and the setup question undoes
  // a failed transfer only while that is the saved choice
  const verifyOnThisDevice = useCallback(() => {
    updateAccountSetupType(AccountSetupType.AddAccount)
    navigation.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [{ name: BCSCScreens.AccountSetup }, { name: BCSCScreens.IdentitySelection }],
      })
    )
  }, [navigation, updateAccountSetupType])

  const rejectedCodePopup = useTransferCodeRejectedPopup({ navigation, onVerify: verifyOnThisDevice })

  const verificationSuccess = useCallback(() => {
    navigation.navigate(BCSCScreens.VerificationSuccess)
  }, [navigation])

  const onPairingCodeScanned = useCallback(() => {
    holdsScanLockRef.current = true
    pairingCodeScannedDuringTransferAlert(
      () => {
        // action: "Try again" - back to the instructions to scan the right QR code (leaving unmounts the locked scanner)
        navigation.navigate(BCSCScreens.TransferAccountInstructions)
      },
      async () => {
        // action: "Verify instead" - a failed transfer may have authorized this device; undo it, then verify here
        await cleanUpAbandonedTransfer()
        holdsScanLockRef.current = false
        if (navigation.isFocused()) {
          verifyOnThisDevice()
        }
      }
    )
  }, [cleanUpAbandonedTransfer, navigation, pairingCodeScannedDuringTransferAlert, verifyOnThisDevice])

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

  const { unlessHoldingScanLock } = rejectedCodePopup
  // A wait, rejection or "Verify instead" that arrived behind another screen navigated nowhere and left the lock held
  useFocusEffect(
    useCallback(() => {
      if (!holdsScanLockRef.current) {
        unlessHoldingScanLock(resetLock)
      }
    }, [resetLock, unlessHoldingScanLock])
  )

  const retryProps = useTransferCodeRetryProps(rejectedCodePopup, { isProcessing, resetLock })

  return <QRScanner onScan={handleScan} {...retryProps} />
}

export default TransferQRScannerScreen
