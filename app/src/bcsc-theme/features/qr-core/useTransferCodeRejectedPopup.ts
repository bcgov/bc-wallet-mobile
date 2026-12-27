import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useAlerts } from '@/hooks/useAlerts'
import { useCallback, useRef, useState } from 'react'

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
  // Lives as long as the scanner, so a later scan that reuses or remembers the code can still undo it
  const scanDeviceCodeRef = useRef<string | undefined>(undefined)
  const undoFailedTransfer = useCallback(() => cleanUpAbandonedTransfer(scanDeviceCodeRef), [cleanUpAbandonedTransfer])
  const [awaitingRetry, setAwaitingRetry] = useState(false)
  const [isCleaningUp, setIsCleaningUp] = useState(false)
  // A ref, so a focus effect that reads it doesn't re-run when the popup or its cleanup comes and goes
  const holdsScanLockRef = useRef(false)
  holdsScanLockRef.current = awaitingRetry || isCleaningUp

  const handleVerifyInstead = useCallback(async () => {
    // Set before the first await, in the same event that closes the popup, so the camera does not restart
    setAwaitingRetry(false)
    setIsCleaningUp(true)
    await undoFailedTransfer()
    setIsCleaningUp(false)
    onCleanedUp?.()
    if (navigation.isFocused()) {
      onVerify()
    }
  }, [undoFailedTransfer, navigation, onCleanedUp, onVerify])

  const onRejected = useCallback(() => {
    if (!navigation.isFocused()) {
      return
    }
    setAwaitingRetry(true)
    transferCodeRejectedAlert(handleVerifyInstead)
  }, [handleVerifyInstead, navigation, transferCodeRejectedAlert])

  const endRetry = useCallback(() => setAwaitingRetry(false), [])

  // A refocus behind the popup must not release the lock: the camera would submit codes the user can't see
  const unlessHoldingScanLock = useCallback((release: () => void) => {
    if (!holdsScanLockRef.current) {
      release()
    }
  }, [])

  return {
    awaitingRetry,
    isCleaningUp,
    onRejected,
    scanDeviceCodeRef,
    undoFailedTransfer,
    endRetry,
    unlessHoldingScanLock,
  }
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
