import { BCSCLoadingProvider } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { DriversLicenseMetadata } from '@/bcsc-theme/utils/card-barcode-decoder'
import { getPhotoMetadata } from '@/bcsc-theme/utils/file-info'
import { isAxiosAppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import * as AutoRequestPermissionHook from '@/hooks/useAutoRequestPermission'
import { initialBCSCSecureState } from '@/store'
import { testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import React from 'react'
import { PhotoMetadata } from 'react-native-bcsc-core'
import { useCameraPermission } from 'react-native-vision-camera'
import { BCSCScreens } from '../../../types/navigators'
import EvidenceCaptureScreen from './EvidenceCaptureScreen'

jest.mock('@/bcsc-theme/api/hooks/useApi')

// MaskedCamera reads appStateStatus from BCSCActivityContext, which BasicAppContext doesn't provide.
jest.mock('@/bcsc-theme/contexts/BCSCActivityContext', () => ({
  useBCSCActivity: jest.fn().mockReturnValue({
    appStateStatus: 'active',
    pauseActivityTracking: jest.fn(),
    resumeActivityTracking: jest.fn(),
  }),
}))

jest.mock('react-native-vision-camera', () => ({
  useCameraPermission: jest.fn(),
}))

// Outputs are memoized per mount like the real hooks, so tests can tell one camera mount's outputs
// from the next. The scanner output forwards to the latest handler, so tests can call it directly.
let mockOutputCount = 0
jest.mock('react-native-vision-camera-barcode-scanner', () => {
  const { useMemo, useRef } = jest.requireActual('react')
  return {
    useBarcodeScannerOutput: (config: any) => {
      const latest = useRef(config)
      latest.current = config
      return useMemo(
        () => ({ id: ++mockOutputCount, onBarcodeScanned: (codes: unknown) => latest.current.onBarcodeScanned(codes) }),
        []
      )
    },
  }
})

jest.mock('@/bcsc-theme/components/utils/camera-output', () => {
  const { useMemo } = jest.requireActual('react')
  return {
    useEvidencePhotoOutput: () => useMemo(() => ({ id: ++mockOutputCount }), []),
  }
})

// Stub the real camera UI out entirely: this suite exercises the screen's own state machine
// (capturing -> reviewing -> accept/retake, barcode handling) rather than MaskedCamera's
// rendering, which has its own test file. Capturing the props it receives lets tests drive
// onPhotoTaken/codeScanner directly instead of poking at a fake camera UI.
let maskedCameraProps: any = null
jest.mock('@/bcsc-theme/components/MaskedCamera', () => ({
  __esModule: true,
  default: (props: any) => {
    maskedCameraProps = props
    return null
  },
}))

const mockScanCard = jest.fn()
const mockHandleScanBarcodes = jest.fn()
const mockHandleScanDriversLicense = jest.fn()
jest.mock('@/bcsc-theme/hooks/useCardScanner', () => ({
  useCardScanner: jest.fn(() => ({
    codeTypes: [],
    scanCard: mockScanCard,
    handleScanBarcodes: mockHandleScanBarcodes,
    handleScanDriversLicense: mockHandleScanDriversLicense,
  })),
}))

let mockAdditionalEvidence: unknown[] = []
const mockClearAdditionalEvidence = jest.fn().mockResolvedValue(undefined)
const mockUpdateEvidenceMetadata = jest.fn().mockResolvedValue(undefined)
const mockTruncateEvidence = jest.fn().mockResolvedValue(undefined)
const mockRemoveEvidenceByType = jest.fn().mockResolvedValue([])
jest.mock('@/bcsc-theme/state/evidence/useEvidence', () => ({
  useEvidence: jest.fn(() => ({
    additionalEvidence: mockAdditionalEvidence,
    clearAdditionalEvidence: mockClearAdditionalEvidence,
    updateEvidenceMetadata: mockUpdateEvidenceMetadata,
    truncateEvidence: mockTruncateEvidence,
    removeEvidenceByType: mockRemoveEvidenceByType,
  })),
}))

const mockDocumentExpiredAlert = jest.fn()
const mockBcscCardAlreadyAddedAlert = jest.fn()
const mockFailedToReadFromLocalStorageAlert = jest.fn()
const mockFailedToWriteToLocalStorageAlert = jest.fn()
jest.mock('@/hooks/useAlerts', () => ({
  useAlerts: jest.fn(() => ({
    documentExpiredAlert: mockDocumentExpiredAlert,
    bcscCardAlreadyAddedAlert: mockBcscCardAlreadyAddedAlert,
    failedToReadFromLocalStorageAlert: mockFailedToReadFromLocalStorageAlert,
    failedToWriteToLocalStorageAlert: mockFailedToWriteToLocalStorageAlert,
  })),
}))

jest.mock('@/bcsc-theme/utils/file-info', () => ({
  getPhotoMetadata: jest.fn(),
}))

jest.mock('@/errors/appError', () => ({
  ...jest.requireActual('@/errors/appError'),
  isAxiosAppError: jest.fn(),
}))

const mockUseCameraPermission = useCameraPermission as jest.Mock
const mockGetPhotoMetadata = getPhotoMetadata as jest.Mock
const mockIsAxiosAppError = jest.mocked(isAxiosAppError)

const buildPhotoMetadata = (): PhotoMetadata => ({
  label: '',
  content_type: 'image/jpeg',
  content_length: 1234,
  date: 1700000000,
  sha256: 'abc123',
  filename: 'photo.jpg',
  file_path: 'mock/photo/path.jpg',
})

const frontSide = {
  side: 'FRONT',
  image_side_name: 'FRONT_SIDE',
  image_side_label: 'Front',
  image_side_tip: 'Front tip',
}
const backSide = {
  side: 'BACK',
  image_side_name: 'BACK_SIDE',
  image_side_label: 'Back',
  image_side_tip: 'Back tip',
}

const buildEvidenceType = (imageSides: unknown[]) => ({
  evidence_type: 'passport',
  has_photo: true,
  group: 'OTHER COUNTRIES' as const,
  group_sort_order: 1,
  sort_order: 1,
  collection_order: 'FIRST' as const,
  document_reference_input_mask: '[0-9]{9}',
  document_reference_label: 'Passport Number',
  document_reference_sample: '123456789',
  image_sides: imageSides,
  evidence_type_label: 'Passport',
})

const mockLicense: DriversLicenseMetadata = {
  licenseNumber: '1234567',
  firstName: 'Jane',
  middleNames: '',
  lastName: 'Doe',
  birthDate: new Date('1990-01-01'),
  expiryDate: new Date('2030-01-01'),
  streetAddress: '123 Main St',
  city: 'Victoria',
  province: 'BC',
  postalCode: 'V8V8V8',
  isoIIN: '636028',
}

describe('EvidenceCapture', () => {
  let mockNavigation: any

  // Wrapped in BCSCLoadingProvider: useAutoRequestPermission renders <LoadingScreen /> (which
  // needs it) for at least the first tick whenever hasPermission starts out false.
  const renderScreen = (cardType: unknown, stateOverride?: Record<string, unknown>) =>
    render(
      <BasicAppContext initialStateOverride={stateOverride as never}>
        <BCSCLoadingProvider>
          <EvidenceCaptureScreen navigation={mockNavigation as never} route={{ params: { cardType } } as never} />
        </BCSCLoadingProvider>
      </BasicAppContext>
    )

  beforeEach(() => {
    mockNavigation = useNavigation()
    jest.clearAllMocks()
    mockNavigation.isFocused = jest.fn(() => true)
    maskedCameraProps = null
    mockAdditionalEvidence = []
    mockUseCameraPermission.mockReturnValue({
      hasPermission: true,
      requestPermission: jest.fn().mockResolvedValue(true),
    })
    mockGetPhotoMetadata.mockImplementation(async () => buildPhotoMetadata())
    mockScanCard.mockImplementation(async () => {})
  })

  afterEach(() => {
    // Restores the useAutoRequestPermission spy (below) to its real implementation — jest.clearAllMocks()
    // only clears call history, not a jest.spyOn's mocked return value, so it would otherwise leak into
    // every later test and permanently stick the screen in its loading state.
    jest.restoreAllMocks()
  })

  it('renders the capture view once camera permission is available', async () => {
    const tree = renderScreen(buildEvidenceType([frontSide]))

    await waitFor(() => expect(tree.getByTestId(testIdWithKey('EvidenceCaptureScreenMaskedCamera'))).toBeTruthy())
    expect(maskedCameraProps.cameraLabel).toBe(frontSide.image_side_label)
  })

  it('renders nothing when no current side to capture', async () => {
    const tree = renderScreen(buildEvidenceType([]))

    await waitFor(() => {
      const testId = tree.queryByTestId(testIdWithKey('EvidenceCaptureScreenMaskedCamera'))
      const photoReviewId = tree.queryByTestId(testIdWithKey('RetakePhoto'))
      expect(testId).toBeNull()
      expect(photoReviewId).toBeNull()
    })
  })

  it('renders loading screen when permissions are loading', async () => {
    jest
      .spyOn(AutoRequestPermissionHook, 'useAutoRequestPermission')
      .mockReturnValue({ isLoading: true, requestFailed: false })

    const tree = render(
      <BasicAppContext>
        <BCSCLoadingProvider>
          <EvidenceCaptureScreen
            navigation={mockNavigation as never}
            route={{ params: { cardType: buildEvidenceType([frontSide]) } } as never}
          />
        </BCSCLoadingProvider>
      </BasicAppContext>
    )

    await waitFor(() => {
      const testId = tree.getByTestId(testIdWithKey('LoadingScreenContent'))
      expect(testId).toBeDefined()
    })
  })

  it('renders PermissionDisabled when camera permission is not granted', async () => {
    mockUseCameraPermission.mockReturnValue({
      hasPermission: false,
      requestPermission: jest.fn().mockResolvedValue(false),
    })

    const tree = renderScreen(buildEvidenceType([frontSide]))

    await waitFor(() => expect(tree.getByTestId(testIdWithKey('OpenSettings'))).toBeTruthy())
  })

  it('ignores code scans with no codes', async () => {
    renderScreen(buildEvidenceType([frontSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([])
    })

    expect(mockScanCard).not.toHaveBeenCalled()
  })

  it('ignores further scans once both serial and license are already captured', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('SERIAL123', mockLicense)
    })

    renderScreen(buildEvidenceType([frontSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'abc' }])
    })
    expect(mockScanCard).toHaveBeenCalledTimes(1)

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'abc' }])
    })
    expect(mockScanCard).toHaveBeenCalledTimes(1)
  })

  it('shows the photo review screen after a photo is taken', async () => {
    const tree = renderScreen(buildEvidenceType([frontSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/photo/path.jpg')
    })

    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())
    expect(tree.queryByTestId(testIdWithKey('EvidenceCaptureScreenMaskedCamera'))).toBeNull()
  })

  it('returns to capturing when the photo is retaken', async () => {
    const tree = renderScreen(buildEvidenceType([frontSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/photo/path.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('RetakePhoto'))).toBeTruthy())

    fireEvent.press(tree.getByTestId(testIdWithKey('RetakePhoto')))

    await waitFor(() => expect(tree.getByTestId(testIdWithKey('EvidenceCaptureScreenMaskedCamera'))).toBeTruthy())
    expect(tree.queryByTestId(testIdWithKey('UsePhoto'))).toBeNull()
  })

  it('gives each camera mount new outputs on a retake and on the next side', async () => {
    const tree = renderScreen(buildEvidenceType([frontSide, backSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())
    const mounts = [maskedCameraProps]

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('RetakePhoto'))).toBeTruthy())
    fireEvent.press(tree.getByTestId(testIdWithKey('RetakePhoto')))
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('EvidenceCaptureScreenMaskedCamera'))).toBeTruthy())
    mounts.push(maskedCameraProps)

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })
    expect(maskedCameraProps.cameraLabel).toBe(backSide.image_side_label)
    mounts.push(maskedCameraProps)

    // A new capture session must never get a previous session's outputs
    expect(new Set(mounts.map((props) => props.photoOutput)).size).toBe(mounts.length)
    expect(new Set(mounts.map((props) => props.codeScanner)).size).toBe(mounts.length)
  })

  it('advances to the next side without submitting when accepting a non-last photo', async () => {
    const tree = renderScreen(buildEvidenceType([frontSide, backSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())
    expect(maskedCameraProps.cameraLabel).toBe(frontSide.image_side_label)

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(mockNavigation.push).not.toHaveBeenCalled()
    await waitFor(() => expect(maskedCameraProps.cameraLabel).toBe(backSide.image_side_label))
  })

  it('submits evidence metadata and navigates to ID collection on the last side', async () => {
    const cardType = buildEvidenceType([frontSide])
    const tree = renderScreen(cardType)
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() =>
      expect(mockUpdateEvidenceMetadata).toHaveBeenCalledWith(
        cardType,
        [expect.objectContaining({ label: frontSide.image_side_name })],
        undefined
      )
    )
    expect(mockNavigation.push).toHaveBeenCalledWith(BCSCScreens.EvidenceIDCollection, {
      cardType,
      documentNumber: undefined,
    })
  })

  it('calls handleScanDriversLicense when a license was scanned before accepting', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback(undefined, mockLicense)
    })

    const tree = renderScreen(buildEvidenceType([frontSide]))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'dl' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    expect(mockHandleScanDriversLicense).toHaveBeenCalledWith(mockLicense)
  })

  it('stops the capture when scanned barcodes switch the user to BCSC, leaving the IDs to the switch (Non-BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('SERIAL123', mockLicense)
    })
    mockHandleScanBarcodes.mockResolvedValue(true)

    const cardType = buildEvidenceType([frontSide])
    const tree = renderScreen(cardType, {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.NonBCSC },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'combo' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    // The switch is told which ID the card was photographed as and settles the IDs itself before it
    // routes. Clearing them here would come after the route was chosen from the stale list.
    await waitFor(() => expect(mockHandleScanBarcodes).toHaveBeenCalledWith('SERIAL123', mockLicense, cardType))
    expect(mockClearAdditionalEvidence).not.toHaveBeenCalled()
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(mockNavigation.push).not.toHaveBeenCalled()
  })

  it('removes the expired card entry and returns to the evidence list on a 400 card-expired error (Non-BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('SERIAL123', mockLicense)
    })
    const cardExpiredError = Object.assign(new Error('card expired'), {
      cause: { message: AppEventCode.CARD_EXPIRED },
    })
    mockHandleScanBarcodes.mockRejectedValue(cardExpiredError)
    mockIsAxiosAppError.mockReturnValue(true)

    const cardType = buildEvidenceType([frontSide])
    const tree = renderScreen(cardType, {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.NonBCSC },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'combo' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    // By type, never by position: an ID chosen since must not be the one removed
    await waitFor(() => expect(mockRemoveEvidenceByType).toHaveBeenCalledWith(cardType))
    expect(mockTruncateEvidence).not.toHaveBeenCalled()
    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.EvidenceTypeList, {
      cardProcess: CardProcess.NonBCSC,
    })
    expect(mockDocumentExpiredAlert).toHaveBeenCalled()
  })

  it.each<[string, (tree: ReturnType<typeof renderScreen>) => void]>([
    ['retook the photo', (tree) => fireEvent.press(tree.getByTestId(testIdWithKey('RetakePhoto')))],
    ['left the screen', () => mockNavigation.isFocused.mockReturnValue(false)],
  ])('ignores a card-expired answer that arrives after the user %s (Non-BCSC flow)', async (_how, abandonShot) => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('SERIAL123', mockLicense)
    })
    let rejectBarcodeCheck!: (error: Error) => void
    mockHandleScanBarcodes.mockReturnValue(new Promise((_resolve, reject) => (rejectBarcodeCheck = reject)))
    mockIsAxiosAppError.mockReturnValue(true)

    const tree = renderScreen(buildEvidenceType([frontSide]), {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.NonBCSC },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'combo' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    // The barcode check is still running when the user gives up on this shot
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })
    expect(mockHandleScanBarcodes).toHaveBeenCalledTimes(1)
    abandonShot(tree)

    await act(async () => {
      rejectBarcodeCheck(Object.assign(new Error('card expired'), { cause: { message: AppEventCode.CARD_EXPIRED } }))
    })

    expect(mockRemoveEvidenceByType).not.toHaveBeenCalled()
    expect(mockNavigation.navigate).not.toHaveBeenCalled()
    expect(mockDocumentExpiredAlert).not.toHaveBeenCalled()
    // The capture stops there: the abandoned photo is never saved
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(mockNavigation.push).not.toHaveBeenCalled()
  })

  it('checks the card again when its card-expired answer came back while the screen was covered (Non-BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('SERIAL123', mockLicense)
    })
    const cardExpiredError = Object.assign(new Error('card expired'), {
      cause: { message: AppEventCode.CARD_EXPIRED },
    })
    mockHandleScanBarcodes.mockRejectedValue(cardExpiredError)
    mockIsAxiosAppError.mockReturnValue(true)

    const cardType = buildEvidenceType([frontSide])
    const tree = renderScreen(cardType, {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.NonBCSC },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'combo' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    // A system modal covers the screen when the answer comes back, so it is not acted on
    mockNavigation.isFocused.mockReturnValue(false)
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })
    expect(mockHandleScanBarcodes).toHaveBeenCalledTimes(1)
    expect(mockRemoveEvidenceByType).not.toHaveBeenCalled()

    // The modal closes on the same photo review: accepting the photo must not let the card through
    mockNavigation.isFocused.mockReturnValue(true)
    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    expect(mockHandleScanBarcodes).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(mockRemoveEvidenceByType).toHaveBeenCalledWith(cardType))
    expect(mockNavigation.navigate).toHaveBeenCalledWith(BCSCScreens.EvidenceTypeList, {
      cardProcess: CardProcess.NonBCSC,
    })
    expect(mockDocumentExpiredAlert).toHaveBeenCalled()
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(mockNavigation.push).not.toHaveBeenCalled()
  })

  it('rejects the registered BC Services Card as the additional photo ID (Non-Photo BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('S00023254', null)
    })

    mockAdditionalEvidence = [{ evidenceType: { evidence_type: 'bcid' }, metadata: [] }]
    const cardType = buildEvidenceType([frontSide])

    const tree = renderScreen(cardType, {
      bcscSecure: {
        ...initialBCSCSecureState,
        cardProcess: CardProcess.BCSCNonPhoto,
        // The 2D barcode's zero-padded form of the serial the camera read from the 1D barcode
        serial: '00S00023254',
      },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'S00023254' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() => expect(mockRemoveEvidenceByType).toHaveBeenCalledWith(cardType))
    expect(mockTruncateEvidence).not.toHaveBeenCalled()
    expect(mockNavigation.navigate).toHaveBeenCalledWith({
      name: BCSCScreens.EvidenceTypeList,
      params: { cardProcess: CardProcess.BCSCNonPhoto },
      merge: true,
    })
    expect(mockBcscCardAlreadyAddedAlert).toHaveBeenCalled()
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(mockHandleScanBarcodes).not.toHaveBeenCalled()
  })

  it('captures a card other than the registered one as the additional photo ID (Non-Photo BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('C00015303', null)
    })

    const tree = renderScreen(buildEvidenceType([frontSide]), {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto, serial: 'S00023254' },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'C00015303' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() => expect(mockUpdateEvidenceMetadata).toHaveBeenCalled())
    expect(mockBcscCardAlreadyAddedAlert).not.toHaveBeenCalled()
    expect(mockTruncateEvidence).not.toHaveBeenCalled()
    expect(mockRemoveEvidenceByType).not.toHaveBeenCalled()
  })

  it('keeps the photo review open with the storage-write alert when the rejected entry cannot be removed (Non-Photo BCSC flow)', async () => {
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('S00023254', null)
    })
    mockRemoveEvidenceByType.mockRejectedValueOnce(new Error('persist failed'))

    const tree = renderScreen(buildEvidenceType([frontSide]), {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto, serial: 'S00023254' },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'S00023254' }])
    })

    act(() => {
      maskedCameraProps.onPhotoTaken('mock/front.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() => expect(mockFailedToWriteToLocalStorageAlert).toHaveBeenCalled())
    expect(mockNavigation.navigate).not.toHaveBeenCalled()
    expect(mockBcscCardAlreadyAddedAlert).not.toHaveBeenCalled()
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
    expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy()
  })

  it('forgets the barcodes of a retaken shot, so a different card is accepted after the registered one was framed (Non-Photo BCSC flow)', async () => {
    // Both codes of the registered card are read, which stops the scanner — then the shot is discarded
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('S00023254', mockLicense)
    })
    const cardType = buildEvidenceType([frontSide])

    const tree = renderScreen(cardType, {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto, serial: 'S00023254' },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'pdf-417', displayValue: 'registered card' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/discarded.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('RetakePhoto'))).toBeTruthy())
    maskedCameraProps = null
    fireEvent.press(tree.getByTestId(testIdWithKey('RetakePhoto')))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    // A different card is framed for the shot that is kept
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('C00015303', null)
    })
    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'other card' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/kept.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() =>
      expect(mockUpdateEvidenceMetadata).toHaveBeenCalledWith(cardType, expect.anything(), [
        { type: 'CODE_128', value: 'C00015303' },
      ])
    )
    expect(mockBcscCardAlreadyAddedAlert).not.toHaveBeenCalled()
    expect(mockRemoveEvidenceByType).not.toHaveBeenCalled()
  })

  it('still rejects the registered BC Services Card when it replaces another card after a retake (Non-Photo BCSC flow)', async () => {
    // Both codes of some other card are read, which stops the scanner — then the shot is discarded
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('C00015303', mockLicense)
    })
    mockAdditionalEvidence = [{ evidenceType: { evidence_type: 'bcid' }, metadata: [] }]
    const cardType = buildEvidenceType([frontSide])

    const tree = renderScreen(cardType, {
      bcscSecure: { ...initialBCSCSecureState, cardProcess: CardProcess.BCSCNonPhoto, serial: 'S00023254' },
    })
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'pdf-417', displayValue: 'other card' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/discarded.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('RetakePhoto'))).toBeTruthy())
    maskedCameraProps = null
    fireEvent.press(tree.getByTestId(testIdWithKey('RetakePhoto')))
    await waitFor(() => expect(maskedCameraProps).not.toBeNull())

    // The registered card is framed for the shot that is kept
    mockScanCard.mockImplementation(async (_codes: unknown, callback: (serial?: string, license?: unknown) => void) => {
      callback('S00023254', null)
    })
    await act(async () => {
      await maskedCameraProps.codeScanner.onBarcodeScanned([{ format: 'code-39', displayValue: 'registered card' }])
    })
    act(() => {
      maskedCameraProps.onPhotoTaken('mock/kept.jpg')
    })
    await waitFor(() => expect(tree.getByTestId(testIdWithKey('UsePhoto'))).toBeTruthy())

    await act(async () => {
      fireEvent.press(tree.getByTestId(testIdWithKey('UsePhoto')))
    })

    await waitFor(() => expect(mockRemoveEvidenceByType).toHaveBeenCalledWith(cardType))
    expect(mockBcscCardAlreadyAddedAlert).toHaveBeenCalled()
    expect(mockUpdateEvidenceMetadata).not.toHaveBeenCalled()
  })
})
