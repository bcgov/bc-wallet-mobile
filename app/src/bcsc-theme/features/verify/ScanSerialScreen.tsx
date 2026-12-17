import { CameraIssue, CameraPermissionFailedIssue } from '@/bcsc-theme/components/CameraIssue'
import { PermissionDisabled } from '@/bcsc-theme/components/PermissionDisabled'
import { LoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { useCardScanner } from '@/bcsc-theme/hooks/useCardScanner'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { CardBarcodeFailure } from '@/bcsc-theme/utils/bc-card-barcode'
import { decodeCardBarcode, ScanableCode, toDriversLicenseMetadata } from '@/bcsc-theme/utils/card-barcode-decoder'
import { CardScan, combineCardBarcodes, EMPTY_CARD_SCAN } from '@/bcsc-theme/utils/card-scan'
import { parseDcn } from '@/bcsc-theme/utils/card-serial'
import { isHandledAppError } from '@/errors/appError'
import { useAutoRequestPermission } from '@/hooks/useAutoRequestPermission'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useTheme,
} from '@bifold/core'
import { useFocusEffect } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LayoutChangeEvent, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, Mask, Rect } from 'react-native-svg'
import { useCameraDevice, useCameraPermission } from 'react-native-vision-camera'
import CodeScanningCamera from '../../components/CodeScanningCamera'
import TorchButton from '../../components/TorchButton'
import { BCSC_SN_SCAN_ZONES, ScanState } from '../../components/utils/camera'
import {
  FailedScanAttempts,
  NO_FAILED_SCAN_ATTEMPTS,
  recordFailedScanAttempt,
  shouldAskAboutCard,
} from './failed-scan-attempts'

/**
 * How long the initial "Scan your card" guidance shows before falling back to
 * the steady-hold help text + manual-entry button.
 */
const SCAN_HELP_TIMEOUT_MS = 0

type ScanSerialScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.ManualSerial>
}

type IdCardMaskOverlayProps = {
  width: number
  height: number
  /** Preview kept visible above and below the card */
  margin: number
  strokeColor: string
  overlayColor?: string
  overlayOpacity?: number
}

/**
 * Deterministic bar/space widths (alternating, starting with a bar) used to
 * fake a barcode look. Values are relative units, scaled to the region.
 */
// 1D barcode (wide, sparse-ish bars).
const BARCODE_PATTERN_1D = [2, 1, 1, 2, 1, 3, 1, 1, 2, 1, 1, 2, 3, 1, 1, 2, 1, 1, 2, 1, 3, 1, 1, 2, 1, 1, 2, 1, 3]
// 2D / PDF417 (denser stacked rows).
const BARCODE_PATTERN_2D = [1, 1, 2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1]

type BarcodeGuideProps = {
  x: number
  y: number
  width: number
  height: number
  pattern: number[]
  /** Direction the individual bars run. @defaultValue 'vertical' */
  bars?: 'vertical' | 'horizontal'
  color?: string
  opacity?: number
}

/**
 * A row (or column) of bars that reads as a barcode, filling the given region.
 * Purely decorative — hints where the card's barcode/magstripe sits.
 */
const BarcodeGuide: React.FC<BarcodeGuideProps> = ({
  x,
  y,
  width,
  height,
  pattern,
  bars = 'vertical',
  color = 'white',
  opacity = 0.8,
}) => {
  const along = bars === 'vertical' ? width : height
  const total = pattern.reduce((sum, seg) => sum + seg, 0)
  const scale = along / total
  let cursor = 0

  return (
    <>
      {pattern.map((seg, i) => {
        const length = seg * scale
        const left = cursor
        cursor += length
        // Even indices are bars; odd indices are the transparent gaps between them.
        if (i % 2 !== 0) {
          return null
        }
        return bars === 'vertical' ? (
          <Rect key={i} x={x + left} y={y} width={length} height={height} fill={color} fillOpacity={opacity} />
        ) : (
          <Rect key={i} x={x} y={y + left} width={width} height={length} fill={color} fillOpacity={opacity} />
        )
      })}
    </>
  )
}

/**
 * Dark overlay with a vertically-oriented ID-card cutout. Mirrors the look of
 * bifold's `MaskType.ID_CARD` (rounded-rect window + stroke) but stands the card
 * up in portrait orientation and is sized to the camera area between the
 * instruction banner and the buttons rather than the whole window.
 */
const IdCardMaskOverlay: React.FC<IdCardMaskOverlayProps> = ({
  width,
  height,
  margin,
  strokeColor,
  overlayColor = 'black',
  overlayOpacity = 0.6,
}) => {
  const availTop = margin
  const availHeight = height - 2 * margin
  // CR-80 ID card ratio (~1.585). bifold uses 1.6 for the landscape card; we
  // invert it (height = width × 1.6) so the card stands vertically. Fill the
  // available area, capped to 82% of the width.
  const cardWidth = Math.min(width * 0.82, availHeight / 1.6)
  const cardHeight = cardWidth * 1.6
  const x = (width - cardWidth) / 2
  const y = availTop + (availHeight - cardHeight) / 2
  const radius = 16

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={width} height={height}>
        <Defs>
          <Mask id="idCardMask">
            <Rect width={width} height={height} fill="white" />
            <Rect x={x} y={y} width={cardWidth} height={cardHeight} rx={radius} ry={radius} fill="black" />
          </Mask>
        </Defs>
        <Rect width={width} height={height} fill={overlayColor} fillOpacity={overlayOpacity} mask="url(#idCardMask)" />
        <Rect
          x={x}
          y={y}
          width={cardWidth}
          height={cardHeight}
          rx={radius}
          ry={radius}
          fill="transparent"
          stroke={strokeColor}
          strokeWidth={3}
        />

        {/* Magstripe — solid bar along the left edge (the card's top edge, held upright) */}
        <Rect
          x={x + cardWidth * 0.09}
          y={y}
          width={cardWidth * 0.23}
          height={cardHeight}
          fill="white"
          fillOpacity={0.5}
        />

        {/* 2D (PDF417) barcode — tall band along the right edge, lower half */}
        <BarcodeGuide
          x={x + cardWidth * 0.76}
          y={y + cardHeight * 0.36}
          width={cardWidth * 0.2}
          height={cardHeight * 0.6}
          bars="horizontal"
          pattern={BARCODE_PATTERN_2D}
        />

        {/* 1D barcode — horizontal band near the top, right of the magstripe */}
        <BarcodeGuide
          x={x + cardWidth * 0.4}
          y={y + cardHeight * 0.04}
          width={cardWidth * 0.55}
          height={cardHeight * 0.07}
          bars="vertical"
          pattern={BARCODE_PATTERN_1D}
        />
      </Svg>
    </View>
  )
}

/**
 * Screen for scanning BC Services Card barcodes.
 * Camera fills the entire screen to fit a standard ID card (CR-80, ~85.6×53.98mm).
 * DL's are ignored, Combo, Photo, and Non-Photo cards are accepted
 */
const ScanSerialScreen: React.FC<ScanSerialScreenProps> = ({ navigation }: ScanSerialScreenProps) => {
  const { t } = useTranslation()
  const { ColorPalette, Spacing } = useTheme()
  const { hasPermission, requestPermission } = useCameraPermission()
  const scanner = useCardScanner()
  const { isLoading, requestFailed } = useAutoRequestPermission(hasPermission, requestPermission)
  const [torchOn, setTorchOn] = useState(false)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [scanState, setScanState] = useState<ScanState>('scanning')
  // Starts on mount; after the timeout we swap the initial guidance for the
  // steady-hold help text.
  const [showHelp, setShowHelp] = useState(false)
  const [cameraFailed, setCameraFailed] = useState(false)
  // A scanned card failed and the failure was already shown (an alert, say) without leaving this
  // screen. The camera stays locked on the card, so Try Again is the way to scan again.
  const [scanFailed, setScanFailed] = useState(false)
  const [cameraKey, setCameraKey] = useState(0)
  // Reported by CodeScanningCamera once it has picked a device. Non-Pro iPads have no
  // torch, and turning one on there makes VisionCamera throw `device/flash-unavailable`.
  const [hasTorch, setHasTorch] = useState(false)
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  const device = useCameraDevice('back')

  const isProcessingScan = useRef(false)
  // Whether the screen has already had focus once — see the focus effect below.
  const hasFocusedRef = useRef(false)
  const cardScanRef = useRef<CardScan>(EMPTY_CARD_SCAN)
  const failedAttempts = useRef<FailedScanAttempts>(NO_FAILED_SCAN_ATTEMPTS)

  useEffect(() => {
    const timer = setTimeout(() => setShowHelp(true), SCAN_HELP_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [])

  const onContainerLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    setSize({ width, height })
  }

  const toggleTorch = () => setTorchOn((prev) => !prev)

  const goToManualEntry = useCallback(() => navigation.navigate(BCSCScreens.ManualSerial), [navigation])

  const onCameraError = useCallback(() => {
    setTorchOn(false)
    setCameraFailed(true)
  }, [])

  const retryCamera = useCallback(() => {
    setCameraFailed(false)
    setScanFailed(false)
    setScanState('scanning')
    setCameraKey((prev) => prev + 1)
    isProcessingScan.current = false
    cardScanRef.current = EMPTY_CARD_SCAN
    failedAttempts.current = NO_FAILED_SCAN_ATTEMPTS
  }, [])

  // Reset the scanner on re-entry (e.g. backing out of the next step) so a previous scan's
  // lock and frozen frame don't linger. The first focus is skipped: the camera has just
  // mounted with fresh state, and remounting it there tore down and recreated the capture
  // session back-to-back — two sessions briefly overlapping on the same device, a known
  // trigger for AVFoundation runtime errors (-11800/-12780) on iOS.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedRef.current) {
        hasFocusedRef.current = true
        return
      }
      retryCamera()
    }, [retryCamera])
  )

  const onCodeScanned = async (barcodes: ScanableCode[]): Promise<boolean> => {
    if (isProcessingScan.current) {
      return true
    }

    const failureReasons: CardBarcodeFailure['reason'][] = []

    for (const code of barcodes) {
      if (code.type === 'unknown') {
        logger.debug('[DecodeBarcodes] Skipping unknown barcode')
        continue
      }

      const decoded = decodeCardBarcode(code)

      if (decoded.source === 'failure') {
        logger.debug('[DecodeBarcodes] Failed to decode barcode', { type: code.type, reason: decoded.reason })
        failureReasons.push(decoded.reason)
        continue
      }

      logger.debug('[DecodeBarcodes] Decoded barcode metadata:', { type: code.type, source: decoded.source })

      cardScanRef.current = combineCardBarcodes(cardScanRef.current, [decoded])
    }

    const { serial, card } = cardScanRef.current

    if (serial && card) {
      // Both barcodes are read — lock the camera so this card is handled once.
      isProcessingScan.current = true
      setScanState('locked')

      // Decoded to spec, so a card with no DCN on either barcode isn't one the backend can match;
      // treat it as a scanning problem rather than asking.
      if (!parseDcn(serial) && !card.dcn) {
        logger.info('[DecodeBarcodes] Scanned card has no DCN, routing to the card scanning error')
        navigation.navigate(BCSCScreens.CardScanningError)
        return true
      }

      try {
        // The backend decides whether this is a BC Services Card; the app holds no card-type rules.
        const result = await scanner.handleScanCardBarcodes(serial, toDriversLicenseMetadata(card))
        if (result.kind === 'unknownCardType') {
          // Stays locked: unlocking would send the same card again every frame.
          navigation.navigate(BCSCScreens.UnknownCardType)
        }
        return true
      } catch (error) {
        // Stay locked: the camera is still on the same card, so unlocking would decode it and fail
        // again every frame. A handled error has already been shown: a card-status error routes the
        // user away (coming back resets the scanner on focus), while an alert leaves them here, so
        // offer Try Again. Anything else gets the error screen, which offers a way on.
        if (isHandledAppError(error)) {
          setScanFailed(true)
          return true
        }
        logger.error('[DecodeBarcodes] Failed to handle the scanned card', error as Error)
        navigation.navigate(BCSCScreens.CardScanningError)
        return true
      }
    }

    // This attempt ended without a complete card, so it counts as a failed attempt whether or not
    // anything in it failed to decode. Otherwise a card whose other barcode the camera never reports
    // (glare, damage, outside the scan zone) would keep scanning forever. A single failure never
    // changes the path: only after repeated ones does the scanner ask about the card.
    failedAttempts.current = recordFailedScanAttempt(failedAttempts.current, failureReasons)

    if (shouldAskAboutCard(failedAttempts.current)) {
      isProcessingScan.current = true
      setScanState('locked')
      // Counts and reasons only, never card data, so we can measure how often this happens.
      logger.info('[DecodeBarcodes] Repeated failed scans, asking whether the citizen has a BC Services Card', {
        failedAttempts: failedAttempts.current.count,
        failureReasons: failedAttempts.current.reasons,
        hasSerial: Boolean(serial),
        hasCard: Boolean(card),
      })
      navigation.navigate(BCSCScreens.CardScanningError)
      return true
    }

    // Still missing the serial or the birthdate — tell CodeScanningCamera to
    // unlock and keep scanning instead of freezing on this one barcode.
    return false
  }

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#000',
    },
    // The banner and the buttons sit above and below the camera rather than on it, so the help text
    // at large OS font sizes shrinks the preview instead of covering the card cutout (#4401)
    topBanner: {
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.lg,
      backgroundColor: ColorPalette.notification.popupOverlay,
      alignItems: 'center',
    },
    instructionText: {
      color: ColorPalette.grayscale.white,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '600',
    },
    instructionSubText: {
      color: ColorPalette.grayscale.white,
      textAlign: 'center',
      fontSize: 14,
      fontWeight: '400',
      marginTop: Spacing.sm,
    },
    cameraArea: {
      flex: 1,
      overflow: 'hidden',
    },
    bottomBar: {
      gap: Spacing.sm,
    },
    torchRow: {
      alignItems: 'flex-end',
      paddingBottom: Spacing.sm,
      paddingRight: Spacing.lg,
    },
    buttonBlock: {
      padding: Spacing.lg,
      backgroundColor: ColorPalette.notification.popupOverlay,
      gap: Spacing.md,
    },
    cameraErrorBlock: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
    },
  })

  // Recolour the framing outline as the card aligns: highlight → green.
  const frameStrokeColor =
    scanState === 'scanning' ? ColorPalette.brand.highlight : scanState === 'aligned' ? '#00CC00' : '#00FF00'

  if (isLoading) {
    return <LoadingScreen />
  }

  // Same layout as a failed camera, so "Enter manually" stays reachable
  if (requestFailed) {
    return (
      <ScanSerialScreenWrapper onEnterManually={goToManualEntry}>
        <CameraPermissionFailedIssue />
      </ScanSerialScreenWrapper>
    )
  }

  if (!hasPermission) {
    return (
      <PermissionDisabled
        permissionType="camera"
        secondaryAction={{
          title: t('BCSC.Instructions.EnterManually'),
          onPress: goToManualEntry,
          testID: testIdWithKey(TestIds.verify.scanSerial.enterManually),
        }}
      />
    )
  }

  // Restarts the camera and scanner, for a failed camera or a scan whose failure was already shown
  const tryAgainButton = (
    <Button
      title={t('BCSC.Scan.TryAgain')}
      accessibilityLabel={t('BCSC.Scan.TryAgain')}
      testID={testIdWithKey(TestIds.verify.scanSerial.retryCamera)}
      onPress={retryCamera}
      buttonType={ButtonType.Secondary}
    />
  )

  if (cameraFailed) {
    return (
      <ScanSerialScreenWrapper onEnterManually={goToManualEntry} secondaryAction={tryAgainButton}>
        <CameraIssue title={t('BCSC.CameraDisclosure.Error')} description={t('BCSC.CameraDisclosure.ErrorMessage')} />
      </ScanSerialScreenWrapper>
    )
  }

  if (!device) {
    return (
      <ScanSerialScreenWrapper onEnterManually={goToManualEntry}>
        <CameraIssue title={t('BCSC.Scan.CameraMissingTitle')} description={t('BCSC.Scan.CameraMissingDescription')} />
      </ScanSerialScreenWrapper>
    )
  }

  return (
    <ScanSerialScreenWrapper
      onEnterManually={goToManualEntry}
      accessory={hasTorch ? <TorchButton active={torchOn} onPress={toggleTorch} /> : null}
      secondaryAction={scanFailed ? tryAgainButton : null}
    >
      <>
        {/* Instruction text — initial guidance until the timeout, then steady-hold help */}
        <View style={styles.topBanner}>
          {showHelp ? (
            <ThemedText variant={'labelTitle'} style={styles.instructionText}>
              {t('BCSC.Scan.HoldSteadyHelp')}
            </ThemedText>
          ) : (
            <>
              <ThemedText variant={'labelTitle'} style={styles.instructionText}>
                {t('BCSC.Scan.ScanYourCard')}
              </ThemedText>
              <ThemedText variant={'labelSubtitle'} style={styles.instructionSubText}>
                {t('BCSC.Scan.LineUpHelp')}
              </ThemedText>
            </>
          )}
        </View>

        {/* Camera fills the space between the banner and the buttons */}
        <View style={styles.cameraArea} onLayout={onContainerLayout}>
          <CodeScanningCamera
            key={cameraKey}
            device={device}
            onCodeScanned={onCodeScanned}
            initialZoom={2}
            scanZones={BCSC_SN_SCAN_ZONES}
            showScanZoneOverlay={false}
            showZoomIndicator={false}
            hideTorchButton
            torchActive={torchOn}
            onToggleTorch={toggleTorch}
            onTorchAvailabilityChange={setHasTorch}
            onError={onCameraError}
            style={StyleSheet.absoluteFill}
          />

          {size ? (
            <IdCardMaskOverlay
              width={size.width}
              height={size.height}
              margin={Spacing.lg}
              strokeColor={frameStrokeColor}
            />
          ) : null}
        </View>
      </>
    </ScanSerialScreenWrapper>
  )
}

type ScanSerialScreenWrapperProps = React.PropsWithChildren<{
  onEnterManually: () => void
  // Rendered right-aligned above the button block, e.g. the torch toggle
  accessory?: React.ReactNode
  // Rendered below "Enter manually", e.g. a retry button
  secondaryAction?: React.ReactNode
}>

// Black full-screen layout shared by every scan state, with "Enter manually" always reachable at the bottom
const ScanSerialScreenWrapper: React.FC<ScanSerialScreenWrapperProps> = ({
  children,
  onEnterManually,
  accessory,
  secondaryAction,
}) => {
  const { t } = useTranslation()
  const { ColorPalette, Spacing } = useTheme()
  const insets = useSafeAreaInsets()

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#000',
    },
    bottomBar: {
      gap: Spacing.sm,
    },
    accessoryRow: {
      alignItems: 'flex-end',
      paddingBottom: Spacing.sm,
      paddingRight: Spacing.lg,
    },
    buttonBlock: {
      padding: Spacing.lg,
      paddingBottom: insets.bottom + Spacing.lg,
      backgroundColor: ColorPalette.notification.popupOverlay,
      gap: Spacing.md,
    },
  })

  return (
    <ScreenWrapper padded={false} scrollable={false} edges={[]}>
      <View style={styles.container}>
        {children}

        <View style={styles.bottomBar}>
          {accessory ? <View style={styles.accessoryRow}>{accessory}</View> : null}
          <View style={styles.buttonBlock}>
            <Button
              title={t('BCSC.Instructions.EnterManually')}
              accessibilityLabel={t('BCSC.Instructions.EnterManually')}
              testID={testIdWithKey(TestIds.verify.scanSerial.enterManually)}
              onPress={onEnterManually}
              buttonType={ButtonType.Primary}
            />
            {secondaryAction}
          </View>
        </View>
      </View>
    </ScreenWrapper>
  )
}

export default ScanSerialScreen
