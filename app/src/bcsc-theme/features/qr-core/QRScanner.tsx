import { CameraIssue, CameraIssueType } from '@/bcsc-theme/components/CameraIssue'
import { PermissionDisabled } from '@/bcsc-theme/components/PermissionDisabled'
import { QRScannerFrame } from '@/bcsc-theme/components/QRScannerFrame'
import { LoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { hitSlop } from '@/constants'
import { useErrorAlert } from '@/contexts/ErrorAlertContext'
import { useAutoRequestPermission } from '@/hooks/useAutoRequestPermission'
import { TestIds } from '@/test-ids/registry'
import { ScanCamera, testIdWithKey, useTheme } from '@bifold/core'
import { useFocusEffect } from '@react-navigation/native'
import { Dispatch, RefObject, SetStateAction, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import { useCameraPermission } from 'react-native-vision-camera'

const RESCAN_DELAY_MS = 1000

export interface QRScannerProps {
  isProcessing: boolean
  onScan: (value: string) => Promise<void>
  /** Restart the camera once no alert is showing, for a scan that ended in one. */
  restartAfterAlert?: boolean
  /** Called just before that restart, to release the scan lock. */
  onRestart?: () => void
}

const useRestartAfterAlert = (
  enabled: boolean | undefined,
  onRestart: (() => void) | undefined,
  isProcessingRef: RefObject<boolean>,
  setScannerKey: Dispatch<SetStateAction<number>>
) => {
  const { isAlertVisible } = useErrorAlert()

  // Keyed on the alert being gone rather than on a button, since another alert can replace it
  useEffect(() => {
    if (!enabled || isAlertVisible) {
      return
    }

    const timer = setTimeout(() => {
      onRestart?.()
      if (!isProcessingRef.current) {
        setScannerKey((prevKey) => prevKey + 1)
      }
    }, RESCAN_DELAY_MS)
    return () => clearTimeout(timer)
  }, [enabled, isAlertVisible, onRestart, isProcessingRef, setScannerKey])
}

/**
 * Presentational QR scanner shared by every scan entry point. It owns the camera UI only; what a scanned
 * value means (strategies, API calls, navigation) belongs to the screen's ViewModel.
 */
const QRScanner = ({ isProcessing, onScan, restartAfterAlert, onRestart }: QRScannerProps) => {
  const { ColorPalette, Spacing } = useTheme()
  const { t } = useTranslation()
  const [torchActive, setTorchActive] = useState(false)
  const { hasPermission, requestPermission } = useCameraPermission()
  const { isLoading: isPermissionLoading, requestFailed: permissionRequestFailed } = useAutoRequestPermission(
    hasPermission,
    requestPermission
  )
  const [scannerKey, setScannerKey] = useState(0)
  const { isErrorModalVisible } = useErrorAlert()
  const modalWasVisibleRef = useRef(false)
  const hasFocused = useRef(false)

  // Ref to prevent stale closure issues in the focus effect
  const isProcessingRef = useRef(isProcessing)
  isProcessingRef.current = isProcessing

  const styles = StyleSheet.create({
    container: { flex: 1 },
    cameraIssueContainer: { flex: 1, backgroundColor: ColorPalette.grayscale.black },
    torchButton: {
      position: 'absolute',
      bottom: Spacing.lg,
      right: Spacing.lg,
      backgroundColor: torchActive ? ColorPalette.grayscale.white : 'rgba(0,0,0,0.4)',
      borderRadius: 24,
      padding: Spacing.sm,
    },
    torchIcon: {
      color: torchActive ? ColorPalette.grayscale.black : ColorPalette.grayscale.white,
    },
    processingOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'center',
      alignItems: 'center',
    },
  })

  useFocusEffect(
    useCallback(() => {
      if (hasFocused.current && !isProcessingRef.current) {
        setScannerKey((prevKey) => prevKey + 1) // remount ScanCamera to clear its frozen state
      }
      hasFocused.current = true
    }, [])
  )

  useEffect(() => {
    const modalJustClosed = modalWasVisibleRef.current && !isErrorModalVisible
    modalWasVisibleRef.current = isErrorModalVisible

    if (!modalJustClosed) {
      return
    }

    // Remount ScanCamera to clear its frozen state, once the modal has finished dismissing
    const timer = setTimeout(() => setScannerKey((prevKey) => prevKey + 1), RESCAN_DELAY_MS)
    return () => clearTimeout(timer)
  }, [isErrorModalVisible])

  useRestartAfterAlert(restartAfterAlert, onRestart, isProcessingRef, setScannerKey)

  if (isPermissionLoading) {
    return <LoadingScreen />
  }
  if (permissionRequestFailed) {
    return (
      <SafeAreaView style={styles.cameraIssueContainer}>
        <CameraIssue type={CameraIssueType.PermissionFailed} />
      </SafeAreaView>
    )
  }
  if (!hasPermission) {
    return <PermissionDisabled permissionType="camera" />
  }

  // ScanCamera owns the camera-frame dedupe (hasFiredRef + cameraActive). If we
  // unmount it while processing, those reset on remount and the same QR — still
  // in the user's frame — re-fires, queuing a duplicate scan. Overlay the
  // spinner instead so the dedupe state survives the in-flight handler.
  return (
    <View style={styles.container}>
      {/* Camera preview + bifold's unlabeled tap-to-focus Pressable: nothing here for a screen reader. */}
      <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <ScanCamera key={scannerKey} handleCodeScan={onScan} torchActive={torchActive} />
      </View>
      <QRScannerFrame message={t('BCSC.Scan.WillScanAutomatically')} />
      <TouchableOpacity
        style={styles.torchButton}
        onPress={() => setTorchActive((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={t(torchActive ? 'BCSC.Scan.TorchOff' : 'BCSC.Scan.TorchOn')}
        hitSlop={hitSlop}
        testID={testIdWithKey(TestIds.main.qrCore.torchToggle)}
      >
        <Icon name={torchActive ? 'flash' : 'flash-off'} size={28} style={styles.torchIcon} />
      </TouchableOpacity>
      {isProcessing && (
        <View style={styles.processingOverlay} pointerEvents="auto">
          <ActivityIndicator size="large" color={ColorPalette.grayscale.white} />
        </View>
      )}
    </View>
  )
}

export default QRScanner
