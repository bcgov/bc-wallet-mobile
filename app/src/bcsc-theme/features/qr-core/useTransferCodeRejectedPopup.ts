import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useAlerts } from '@/hooks/useAlerts'
import { useCallback, useState } from 'react'

type TransferCodeRejectedPopupOptions = {
  /** The scanner screen's navigation; a scanner the user has left shows and navigates nothing. */
  navigation: { isFocused: () => boolean }
  /** Runs after "Verify instead" has cleaned up, whether or not the user is still on the scanner. */
  onCleanedUp?: () => void
  /** Leaves the scanner for verification. */
  onVerify: () => void
}

/** The popup for a rejected transfer code, and the state each scanner needs while it shows. */
export const useTransferCodeRejectedPopup = ({
  navigation,
  onCleanedUp,
  onVerify,
}: TransferCodeRejectedPopupOptions) => {
  const { transferCodeRejectedAlert } = useAlerts()
  const cleanUpAbandonedTransfer = useAbandonedTransferCleanup()
  const [awaitingRetry, setAwaitingRetry] = useState(false)
  const [isCleaningUp, setIsCleaningUp] = useState(false)

  const handleVerifyInstead = useCallback(async () => {
    // Set before the first await, in the same event that closes the popup, so the camera does not restart
    setAwaitingRetry(false)
    setIsCleaningUp(true)
    await cleanUpAbandonedTransfer()
    setIsCleaningUp(false)
    onCleanedUp?.()
    if (navigation.isFocused()) {
      onVerify()
    }
  }, [cleanUpAbandonedTransfer, navigation, onCleanedUp, onVerify])

  const onRejected = useCallback(() => {
    if (!navigation.isFocused()) {
      return
    }
    setAwaitingRetry(true)
    transferCodeRejectedAlert(handleVerifyInstead)
  }, [handleVerifyInstead, navigation, transferCodeRejectedAlert])

  const endRetry = useCallback(() => setAwaitingRetry(false), [])

  return { awaitingRetry, isCleaningUp, onRejected, endRetry }
}

/**
 * The `QRScanner` props for a scanner that shows the popup. Separate from the popup itself, which the scan
 * strategies need before the scanner state exists.
 */
export const useTransferCodeRetryProps = (
  { awaitingRetry, isCleaningUp, endRetry }: ReturnType<typeof useTransferCodeRejectedPopup>,
  { isProcessing, resetLock }: { isProcessing: boolean; resetLock: () => void }
) => {
  const onRestart = useCallback(() => {
    endRetry()
    resetLock()
  }, [endRetry, resetLock])

  return { isProcessing: isProcessing || isCleaningUp, restartAfterAlert: awaitingRetry, onRestart }
}
