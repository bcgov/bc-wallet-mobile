import { Platform } from 'react-native'
import { CameraDevice } from 'react-native-vision-camera'
import { Barcode, BarcodeFormat } from 'react-native-vision-camera-barcode-scanner'

// ─── Shared Types ─────────────────────────────────────────────────────────────

/** Axis-aligned bounding rectangle */
export type Rect = { x: number; y: number; width: number; height: number }

/**
 * Plain-object snapshot of a scanned barcode.
 *
 * VisionCamera v5 `Barcode`s are native hybrid objects (getters over native memory), so they
 * can't be spread or held onto safely — their fields are copied out once, in the scan callback.
 */
export interface ScannedCode {
  /** Barcode format (e.g. 'code-39', 'pdf-417') */
  type: BarcodeFormat
  /** Decoded value, if the scanner could decode one */
  value?: string
  /** Bounding box relative to the scanned frame */
  frame: Rect
  /** Corner points relative to the scanned frame */
  corners: { x: number; y: number }[]
}

/** Copy the fields we use off a native `Barcode` into a plain `ScannedCode`. */
export const toScannedCode = (barcode: Barcode): ScannedCode => {
  const { left, right, top, bottom } = barcode.boundingBox
  return {
    type: barcode.format,
    value: barcode.rawValue ?? barcode.displayValue,
    frame: { x: left, y: top, width: right - left, height: bottom - top },
    corners: barcode.cornerPoints.map(({ x, y }) => ({ x, y })),
  }
}

/**
 * Extended code interface with position and orientation metadata
 */
export interface EnhancedCode extends ScannedCode {
  /** Position of the barcode in camera container coordinates */
  position?: Rect
  /** Orientation of the barcode (horizontal or vertical) */
  orientation?: 'horizontal' | 'vertical'
  /** Whether the code is aligned with the scan zone */
  isAligned?: boolean
  /** Whether the code has been validated through consecutive readings */
  isValidated?: boolean
  /** Number of consecutive identical readings for this code */
  readingCount?: number
}

/**
 * A saved scan zone describing where a barcode is expected on a card.
 * Coordinates are normalized (0–1) relative to the camera container.
 */
export interface ScanZone {
  /** Barcode format types expected in this zone (e.g. ['code-39'], ['pdf-417']) */
  types: string[]
  /** Normalized bounding box (0–1) relative to the camera container */
  box: Rect
}

/** Collective scan state: scanning → aligned → locked */
export type ScanState = 'scanning' | 'aligned' | 'locked'

// ─── Pure Utility Functions ───────────────────────────────────────────────────

/**
 * Calculate barcode orientation from its corner points.
 *
 * @param corners Corner points of the detected barcode
 * @returns 'horizontal' if wider than tall, 'vertical' otherwise
 */
export const calculateBarcodeOrientation = (corners?: { x: number; y: number }[]): 'horizontal' | 'vertical' => {
  if (!corners || corners.length < 2) {
    return 'horizontal'
  }
  const width = Math.abs(corners[1].x - corners[0].x)
  const height = Math.abs(corners[2].y - corners[0].y)
  return width > height ? 'horizontal' : 'vertical'
}

/**
 * Clamp a zoom level to the device's supported min/max range.
 *
 * @param target Requested zoom level
 * @param min Device minimum zoom (e.g. device.minZoom ?? 1)
 * @param max Device maximum zoom (e.g. device.maxZoom ?? 10)
 * @returns Clamped zoom value within [min, max]
 */
export const clampZoom = (target: number, min: number, max: number): number => Math.max(min, Math.min(target, max))

/**
 * Transform a barcode box from scanner-frame space to preview container space.
 *
 * `cameraFrameWidth`/`cameraFrameHeight` are the scanner output's `currentResolution`, which is
 * unrotated (sensor landscape) on both platforms. The box itself differs:
 *
 * **iOS**: the scanner output passes ML Kit the raw landscape buffer without rotating it, so
 *   the box is in landscape buffer pixels. Normalize, then rotate into portrait.
 *
 * **Android**: ML Kit applies the image's `rotationDegrees`, so the box is already upright
 *   (e.g. 3000×4000) while the resolution is not (4000×3000). Swap the frame dimensions only.
 *
 * With resizeMode="cover", the camera preview fills the container while maintaining
 * aspect ratio, center-cropping any overflow. We use Math.max(scaleX, scaleY) for
 * the uniform scale and compute centering offsets for the cropped dimension.
 *
 * @param frame Code bounding box in scanner-frame coordinates
 * @param cameraFrameWidth Width of the scanner output's `currentResolution`
 * @param cameraFrameHeight Height of the scanner output's `currentResolution`
 * @param containerWidth Width of the camera preview container in pixels
 * @param containerHeight Height of the camera preview container in pixels
 * @param windowDimensions Current window dimensions, used to detect device orientation
 * @returns Bounding box mapped to container coordinate space
 */
export const transformBarcodeCoordinates = (
  frame: Rect,
  cameraFrameWidth: number,
  cameraFrameHeight: number,
  containerWidth: number,
  containerHeight: number,
  windowDimensions: { width: number; height: number }
): Rect => {
  let fw = cameraFrameWidth
  let fh = cameraFrameHeight
  let fx = frame.x
  let fy = frame.y
  let fWidth = frame.width
  let fHeight = frame.height

  // Use WINDOW dimensions to detect device orientation, not container dimensions.
  // The camera container may be wider than tall (e.g., 411×377) even in portrait mode
  // due to UI chrome (nav bars, buttons) consuming vertical space.
  const isDevicePortrait = windowDimensions.height > windowDimensions.width
  const isFrameLandscape = fw > fh

  if (isDevicePortrait) {
    if (Platform.OS === 'ios') {
      // iOS: the box is in the raw landscape buffer. For the portrait back camera,
      // buffer X runs top-to-bottom on screen and buffer Y runs right-to-left.
      const normX = fx / cameraFrameWidth
      const normY = fy / cameraFrameHeight
      const normW = fWidth / cameraFrameWidth
      const normH = fHeight / cameraFrameHeight

      // Portrait frame: short axis = width, long axis = height
      fw = Math.min(cameraFrameWidth, cameraFrameHeight)
      fh = Math.max(cameraFrameWidth, cameraFrameHeight)

      // Swap axes: sensor Y → display X (mirrored), sensor X → display Y
      fx = (1 - normY - normH) * fw
      fy = normX * fh
      fWidth = normH * fw
      fHeight = normW * fh
    } else if (isFrameLandscape) {
      // Android: the box is already upright; only the resolution needs swapping.
      fw = cameraFrameHeight
      fh = cameraFrameWidth
    }
  }

  // Cover mode scaling: use the larger scale factor to fill the container
  const scaleX = containerWidth / fw
  const scaleY = containerHeight / fh
  const scale = Math.max(scaleX, scaleY)

  // Centering offset for the dimension that overflows the container
  const offsetX = (containerWidth - fw * scale) / 2
  const offsetY = (containerHeight - fh * scale) / 2

  return {
    x: fx * scale + offsetX,
    y: fy * scale + offsetY,
    width: fWidth * scale,
    height: fHeight * scale,
  }
}

/**
 * Check if a barcode's bounding box falls within any matching scan zone.
 *
 * When custom `scanZones` are provided, checks against those (with type matching).
 * Otherwise falls back to the default centered scan zone overlay (`scanZoneBounds`).
 *
 * Uses a box-in-zone check, with proportional expansion by `marginFactor` on each side.
 *
 * @param codePosition Detected code's position in container coordinates
 * @param codeType Optional barcode type for type-aware zone matching
 * @param containerSize Dimensions of the camera preview container (null → returns false)
 * @param scanZones Pre-defined scan zones with normalized (0–1) coordinates
 * @param scanZoneBounds Fallback default scan zone in absolute container coordinates
 * @param marginFactor Proportional expansion of zone bounds for alignment tolerance (default 0)
 * @returns true if the code box falls within any matching scan zone (± margin)
 */
export const isCodeAlignedWithZones = (
  codePosition: Rect,
  codeType: string | undefined,
  containerSize: { width: number; height: number } | null,
  scanZones: ScanZone[] | undefined,
  scanZoneBounds: Rect | null,
  marginFactor: number = 0
): boolean => {
  if (!containerSize) {
    return false
  }

  const isFullyWithinBounds = (bounds: Rect, margin: { x: number; y: number }): boolean =>
    codePosition.x >= bounds.x - margin.x &&
    codePosition.y >= bounds.y - margin.y &&
    codePosition.x + codePosition.width <= bounds.x + bounds.width + margin.x &&
    codePosition.y + codePosition.height <= bounds.y + bounds.height + margin.y

  if (scanZones && scanZones.length > 0) {
    return scanZones.some((zone) => {
      // If zone specifies types, only match compatible barcode types
      if (codeType && zone.types.length > 0 && !zone.types.includes(codeType)) {
        return false
      }
      // Convert normalized (0–1) box to absolute container coordinates
      const absX = zone.box.x * containerSize.width
      const absY = zone.box.y * containerSize.height
      const absW = zone.box.width * containerSize.width
      const absH = zone.box.height * containerSize.height

      // Expand zone bounds proportionally for tolerance
      const marginX = absW * marginFactor
      const marginY = absH * marginFactor

      return isFullyWithinBounds({ x: absX, y: absY, width: absW, height: absH }, { x: marginX, y: marginY })
    })
  }

  // Fallback: check against default scan zone overlay bounds
  if (!scanZoneBounds) {
    return false
  }

  const marginX = scanZoneBounds.width * marginFactor
  const marginY = scanZoneBounds.height * marginFactor

  return isFullyWithinBounds(scanZoneBounds, { x: marginX, y: marginY })
}

/**
 * Determine the collective scan state from the current set of enhanced codes.
 *
 * Transitions:
 * - `'scanning'`  — fewer than `minCodesForAligned` qualifying codes detected
 * - `'aligned'`   — enough qualifying codes, but not yet consistently read
 * - `'locked'`    — all qualifying codes have been read ≥ `lockReadingThreshold` times
 *
 * All identified (non-empty value) codes qualify for these transitions — position
 * on screen is not a gate. Card identity is validated downstream by decoding
 * content (`ScanSerialScreen.onCodeScanned` → `decodeCardBarcode`); a scan that decodes to a
 * DL-only card with no BCSC serial is rejected there via the `onCodeScanned`
 * `false` return, which resets the scanner. `isAligned` is still computed per
 * code (see `enhanceSingleCode`) but only drives focus-cycle prioritisation and
 * the (purely visual) scan zone outline colour — never whether a scan counts.
 *
 * @param codes Enhanced codes from the current scan frame
 * @param options Thresholds controlling state transitions
 * @returns The new scan state and the qualifying codes that drove the transition
 */
export const determineScanState = (
  codes: EnhancedCode[],
  options: {
    minCodesForAligned: number
    lockReadingThreshold: number
  }
): { newScanState: ScanState; qualifyingCodes: EnhancedCode[] } => {
  const { minCodesForAligned, lockReadingThreshold } = options
  const identifiedCodes = codes.filter((c) => c.value && c.value.length > 0)

  // Every identified code qualifies — no alignment/position filter.
  const qualifyingCodes = identifiedCodes

  const qualifyingCount = qualifyingCodes.length
  const allLocked =
    qualifyingCount >= minCodesForAligned && qualifyingCodes.every((c) => (c.readingCount ?? 0) >= lockReadingThreshold)

  let newScanState: ScanState
  if (allLocked) {
    newScanState = 'locked'
  } else if (qualifyingCount >= minCodesForAligned) {
    newScanState = 'aligned'
  } else {
    newScanState = 'scanning'
  }

  return { newScanState, qualifyingCodes }
}

/** A validated code carried over from a recent frame, with the time it was recorded. */
export type AccumulatedCode = { code: EnhancedCode; timestamp: number }

/**
 * Merge a locked frame's qualifying codes with any recently-validated codes carried
 * over from the accumulator, so a lock that only required a single barcode (e.g.
 * `minCodesForAligned === 1` for the single-zone `BCSC_SN_SCAN_ZONES`) still hands
 * along a different barcode that was read moments earlier but dropped out of frame
 * before the lock — e.g. the birthdate-bearing PDF-417 on a combo card when the
 * easier code-39 serial alone satisfies the lock threshold first.
 *
 * Ordering: accumulated extras are returned FIRST, current-frame codes LAST. The caller
 * (`ScanSerialScreen.onCodeScanned`, via `combineCardBarcodes`) applies "later code wins"
 * when the same kind of data shows up twice, so putting the current frame last means a
 * fresher reading always overrides a stale accumulated one of the same decoded kind —
 * ordering alone resolves that conflict, no extra same-kind filtering is needed here. Only
 * exact `${type}-${value}` duplicates against the current frame are dropped from
 * the accumulator; anything else (including a stale same-type/different-value
 * entry) is passed through and left for the ordering to resolve downstream.
 *
 * Scoping: eligibility is time-based only (`windowMs`), not card-identity-based —
 * this is what makes the normal combo-card case work. Known limitation (accepted,
 * minor): if the user swaps to a *different* physical BCSC card mid-scan within the
 * window and the new card's serial locks before the prior card's PDF-417 expires,
 * the merge can pair a serial from card B with a birthdate from card A. This is
 * self-correcting — the backend rejects the mismatched serial+birthdate
 * (`VerificationCardError.MismatchedSerial` → retry), so it never produces an
 * incorrect authorization or corrupts data. Clearing on barcode-reading decay was
 * considered and rejected: that would defeat the feature, since carrying a
 * no-longer-visible barcode into the lock is precisely the point. A correct
 * card-identity-aware invalidation is deferred as out of scope.
 *
 * @param currentFrameCodes Qualifying codes from the frame that triggered the lock
 * @param accumulated Map of recently-validated codes, keyed by `${type}-${value}`
 * @param windowMs Max age (ms) for an accumulated entry to still be eligible
 * @param now Current time in ms (injectable for tests; defaults to `Date.now()`)
 * @returns Current-frame codes plus any still-fresh, non-duplicate accumulated codes, extras first
 */
export const mergeLockedCodesWithAccumulated = (
  currentFrameCodes: EnhancedCode[],
  accumulated: ReadonlyMap<string, AccumulatedCode>,
  windowMs: number,
  now: number = Date.now()
): EnhancedCode[] => {
  const currentFrameKeys = new Set(currentFrameCodes.map((c) => `${c.type}-${c.value}`))

  const accumulatedExtras: EnhancedCode[] = []
  accumulated.forEach((entry, key) => {
    if (now - entry.timestamp > windowMs) {
      return
    }
    if (currentFrameKeys.has(key)) {
      return
    }
    accumulatedExtras.push(entry.code)
  })

  return [...accumulatedExtras, ...currentFrameCodes]
}

// VisionCamera v5 passes iOS errors to JS as `String(describing: NSError)`, so the AVError code is in the message
const AV_ERROR_MEDIA_SERVICES_WERE_RESET = /AVFoundationErrorDomain Code=-11819\b/
const AV_ERROR_SESSION_NOT_RUNNING = /AVFoundationErrorDomain Code=-11803\b/
// 1800 is a generic AVError, but the underlying OS error code is 561017449 / '!pri' (microphone in use by another app)
const AV_MICROPHONE_IN_USE = /AVFoundationErrorDomain Code=-11800\b.*(?:\b561017449\b|'!pri')/

// CameraX `ImageCaptureException.ERROR_CAMERA_CLOSED`
const CAMERAX_CAMERA_CLOSED = 'Camera is closed.'

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : '')

/**
 * Whether a camera `onError` error is one the session recovers from on its own, so a single
 * occurrence should not fail the camera over.
 *
 * On iOS a media services reset stops the capture session, and our VisionCamera patch restarts it
 * (see PATCH_NOTES.md). If that restart fails, AVFoundation posts another runtime error straight
 * away, so callers can treat a repeat within a short window as fatal.
 *
 * Android reports only critical CameraX errors through `onError` (recoverable ones arrive as
 * interruptions), so every error stays fatal there.
 *
 * @param error The error passed to the Camera `onError` callback
 * @param platform Platform the app is running on (injectable for tests)
 * @returns true if the error should be given a chance to recover before failing over
 */
export const isRecoverableCameraRuntimeError = (error: unknown, platform: string = Platform.OS): boolean =>
  platform === 'ios' && AV_ERROR_MEDIA_SERVICES_WERE_RESET.test(errorMessage(error))

/**
 * Whether a photo capture failed only because the camera wasn't running at that moment (stopped,
 * interrupted or restarting), so the user can simply try again.
 *
 * @param error The error thrown by the photo capture
 * @returns true if the capture can be retried once the camera is running again
 */
export const isCameraNotReadyCaptureError = (error: unknown): boolean => {
  const message = errorMessage(error)

  return AV_ERROR_SESSION_NOT_RUNNING.test(message) || message.includes(CAMERAX_CAMERA_CLOSED)
}

/**
 * Whether the microphone is in use by another app (ie: FaceTime, Call, etc.)
 *
 * @param error The error thrown by the camera or microphone
 * @returns true if the microphone is in use by another app
 */
export const isMicrophoneInUseError = (error: unknown): boolean => {
  return AV_MICROPHONE_IN_USE.test(errorMessage(error))
}

/**
 * Get camera metadata including the selected device and format, with deduplicated formats.
 * Mostly used for logging and debugging purposes.
 *
 * @param device The CameraDevice to get metadata for
 * @returns An object containing the selected device and format, with deduplicated formats
 */
export const getCameraMetadata = (device?: CameraDevice) => {
  if (!device) {
    return {
      selectedDevice: null,
    }
  }

  return {
    selectedDevice: {
      id: device.id,
      name: device.name,
      position: device.position,
      hasFlash: device.hasFlash,
      hasTorch: device.hasTorch,
      supportsLowLightBoost: device.supportsLowLightBoost,
      minZoom: device.minZoom,
      maxZoom: device.maxZoom,
      photoHDR: device.supportsPhotoHDR,
    },
  }
}

/**
 * Scan zone for the BC Services Card / Driver's License serial number scan screen.
 * Coordinates are normalized (0–1) relative to the camera container (portrait).
 *
 * This single zone maps to the interior of the vertical ID-card framing overlay
 * shown on ScanSerialScreen (the `MaskType.ID_CARD`-style cutout, stood up in
 * portrait). A barcode counts as aligned when it falls inside this region, i.e.
 * inside the card the user is framing — so wherever the 1D (Code-39/Code-128) or
 * 2D (PDF-417) barcode sits on the card, placing the card in the outline aligns it.
 *
 * The card overlay keeps an exact CR-80 ratio while the zone is a fixed normalized
 * box, so the two line up closely (not pixel-exact) across device aspect ratios;
 * the alignment margin in CodeScanningCamera absorbs the small difference.
 *
 * NOTE (bm + cv): For now, we use one zone to reduce confusion around the two
 * separate barcodes, which can be harder to scan and may be absent on older cards.
 * We may revisit this to allow either barcode region to trigger alignment with
 * clear feedback on which barcode is being detected.
 */
export const BCSC_SN_SCAN_ZONES: ScanZone[] = [
  { types: ['code-39', 'code-128', 'pdf-417'], box: { x: 0.18, y: 0.2, width: 0.64, height: 0.52 } },
]
