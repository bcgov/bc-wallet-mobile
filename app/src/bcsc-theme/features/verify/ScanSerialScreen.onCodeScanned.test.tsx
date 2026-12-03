import { BCSCScreens } from '@/bcsc-theme/types/navigators'
import {
  BC_BCID_BARCODE_Y,
  BC_BCSC_BARCODE_C,
  BC_COMBO_BARCODE_K,
  BC_DL_BARCODE_NO_DCN_A,
  BC_DL_BARCODE_S,
} from '@/bcsc-theme/utils/__fixtures__/barcodes'
import { ScanableCode } from '@/bcsc-theme/utils/card-barcode-decoder'
import { AppError, ErrorCategory } from '@/errors'
import { AppEventCode } from '@/events/appEventCode'
import { TestIds } from '@/test-ids/registry'
import { bifoldLoggerInstance, testIdWithKey } from '@bifold/core'
import { useNavigation } from '@mocks/custom/@react-navigation/core'
import { BasicAppContext } from '@mocks/helpers/app'
import { useFocusEffect } from '@react-navigation/native'
import { act, fireEvent, render } from '@testing-library/react-native'
import React from 'react'
import { Rect } from 'react-native-svg'
import { FAILED_SCAN_ATTEMPTS_BEFORE_ASKING } from './failed-scan-attempts'
import ScanSerialScreen from './ScanSerialScreen'

jest.mock('@/bcsc-theme/api/hooks/useApi')

const mockHandleScanCardBarcodes = jest.fn()
jest.mock('@/bcsc-theme/hooks/useCardScanner', () => ({
  useCardScanner: () => ({
    handleScanCardBarcodes: mockHandleScanCardBarcodes,
  }),
}))

// Hands the screen's onCodeScanned to the test, so the real decoder runs without a camera.
const mockCamera: { onCodeScanned?: (codes: ScanableCode[]) => Promise<void | boolean>; onError?: () => void } = {}
jest.mock('../../components/CodeScanningCamera', () => ({
  __esModule: true,
  default: (props: { onCodeScanned: (codes: ScanableCode[]) => Promise<void | boolean>; onError: () => void }) => {
    mockCamera.onCodeScanned = props.onCodeScanned
    mockCamera.onError = props.onError
    return null
  },
}))

jest.mock('react-native-vision-camera', () => ({
  useCameraDevice: jest.fn(() => ({ id: 'back', hasTorch: true })),
  useCameraPermission: jest.fn(() => ({ hasPermission: true, requestPermission: jest.fn() })),
}))

jest.mock('../../contexts/BCSCLoadingContext', () => ({
  ...jest.requireActual('../../contexts/BCSCLoadingContext'),
  LoadingScreen: () => null,
}))

const mockUseFocusEffect = useFocusEffect as jest.Mock

const code39 = (value?: string): ScanableCode => ({ type: 'code-39', value })
const code128 = (value?: string): ScanableCode => ({ type: 'code-128', value })
const pdf417 = (value: string): ScanableCode => ({ type: 'pdf-417', value })

const serial = code39('K12345678')
const otherSerial = code128('A06198657')
const licence = pdf417(BC_DL_BARCODE_S)
// A different birth date from the S licence (1982-01-04), so a replaced card is visible in the result.
const otherLicence = pdf417(BC_DL_BARCODE_NO_DCN_A)
const damaged = pdf417(BC_DL_BARCODE_S.replace('00S00023254?', 'S00023254?'))
const unknown: ScanableCode = { type: 'unknown', value: 'UNKNOWN-VALUE-1' }

const SERIAL_BIRTH_DATE = new Date(1982, 0, 4)
const OTHER_BIRTH_DATE = new Date(1970, 8, 6)

let navigation: unknown

// The screen swaps in its help text on a 0 ms timer from mount; let it land inside act.
const settleHelpTimer = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

const renderScreen = async () => {
  const utils = render(
    <BasicAppContext>
      <ScanSerialScreen navigation={navigation as never} />
    </BasicAppContext>
  )
  await settleHelpTimer()
  return utils
}

const ATTEMPTS = FAILED_SCAN_ATTEMPTS_BEFORE_ASKING

const navigationMock = () => navigation as ReturnType<typeof useNavigation>

const scan = async (codes: ScanableCode[]): Promise<void | boolean> => {
  let result: void | boolean = undefined
  await act(async () => {
    result = await mockCamera.onCodeScanned?.(codes)
  })
  return result
}

// Hands `codes` to the screen as `times` separate attempts, returning each attempt's result.
const failTimes = async (times: number, codes: ScanableCode[] = [damaged]) => {
  const results: (void | boolean)[] = []
  for (let attempt = 0; attempt < times; attempt++) {
    results.push(await scan(codes))
  }
  return results
}

describe('ScanSerialScreen onCodeScanned', () => {
  // The container's init() swaps in this shared logger, whatever BasicAppContext registers.
  const debugSpy = jest.spyOn(bifoldLoggerInstance, 'debug').mockImplementation(() => undefined)

  beforeEach(() => {
    navigation = useNavigation()
    jest.clearAllMocks()
    mockHandleScanCardBarcodes.mockResolvedValue({ kind: 'authorized' })
  })

  afterAll(() => {
    debugSpy.mockRestore()
  })

  it('skips an unknown code, then hands a complete card to handleScanCardBarcodes', async () => {
    render(
      <BasicAppContext>
        <ScanSerialScreen navigation={useNavigation() as never} />
      </BasicAppContext>
    )
    await settleHelpTimer()

    const unknownCode: ScanableCode = { type: 'unknown', value: 'UNKNOWN-VALUE-1' }
    const serial: ScanableCode = { type: 'code-39', value: 'K12345678' }
    const licence: ScanableCode = { type: 'pdf-417', value: BC_DL_BARCODE_S }
    const damaged: ScanableCode = { type: 'pdf-417', value: BC_DL_BARCODE_S.replace('00S00023254?', 'S00023254?') }

    let firstBatch: void | boolean = undefined
    await act(async () => {
      firstBatch = await mockCamera.onCodeScanned?.([unknownCode, serial, damaged])
    })

    // The serial is captured but there is no birth date yet, so the camera keeps scanning.
    expect(firstBatch).toBe(false)
    expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()

    let secondBatch: void | boolean = undefined
    await act(async () => {
      secondBatch = await mockCamera.onCodeScanned?.([licence])
    })

    expect(secondBatch).toBe(true)
    expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
      'K12345678',
      expect.objectContaining({ birthDate: new Date(1982, 0, 4) })
    )

    const loggedArguments = JSON.stringify(debugSpy.mock.calls)
    for (const sensitive of [
      'UNKNOWN-VALUE-1',
      'K12345678',
      BC_DL_BARCODE_S,
      'S00023254',
      'SPECIMEN',
      'specimen',
      '2222222',
    ]) {
      expect(loggedArguments).not.toContain(sensitive)
    }
    expect(loggedArguments).toContain('"source":"1d"')
    expect(loggedArguments).toContain('"source":"pdf417"')
    expect(loggedArguments).toContain('"reason":"damaged"')
  })

  describe('completing a scan', () => {
    it('completes when the serial and the licence arrive in one batch', async () => {
      await renderScreen()

      expect(await scan([serial, licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('completes when the licence comes before the serial in one batch', async () => {
      await renderScreen()

      expect(await scan([licence, serial])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('completes when the serial arrives first and the licence in a later batch', async () => {
      await renderScreen()

      expect(await scan([serial])).toBe(false)
      expect(await scan([licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('completes when the licence arrives first and the serial in a later batch', async () => {
      await renderScreen()

      expect(await scan([licence])).toBe(false)
      expect(await scan([serial])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('keeps scanning on an empty batch', async () => {
      await renderScreen()

      expect(await scan([])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('keeps scanning when a combo card is seen twice without a separate 1D serial', async () => {
      await renderScreen()
      const combo = pdf417(BC_COMBO_BARCODE_K)

      expect(await scan([combo])).toBe(false)
      expect(await scan([combo])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('uses the 1D serial, not the card number in the PDF-417, whichever card it is', async () => {
      await renderScreen()

      expect(await scan([pdf417(BC_BCID_BARCODE_Y)])).toBe(false)
      expect(await scan([pdf417(BC_BCSC_BARCODE_C)])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('replaces the serial with the latest one read across batches', async () => {
      await renderScreen()

      expect(await scan([serial])).toBe(false)
      expect(await scan([otherSerial])).toBe(false)
      expect(await scan([licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'A06198657',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('replaces the card with the latest one read across batches', async () => {
      await renderScreen()

      expect(await scan([otherLicence])).toBe(false)
      expect(await scan([licence])).toBe(false)
      expect(await scan([serial])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('treats a card with no card number in its security field like any other card', async () => {
      await renderScreen()

      expect(await scan([otherLicence])).toBe(false)
      expect(await scan([serial])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: OTHER_BIRTH_DATE })
      )
    })
  })

  describe('competing reads in one batch', () => {
    it('uses the later serial when two serials arrive before the licence', async () => {
      await renderScreen()

      expect(await scan([serial, otherSerial, licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'A06198657',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('uses the later card when two cards arrive before the serial', async () => {
      await renderScreen()

      expect(await scan([licence, otherLicence, serial])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: OTHER_BIRTH_DATE })
      )
    })

    it('decides once, after the whole batch, so later replacements win over an earlier complete pair', async () => {
      await renderScreen()

      expect(await scan([serial, licence, otherSerial, otherLicence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'A06198657',
        expect.objectContaining({ birthDate: OTHER_BIRTH_DATE })
      )
    })
  })

  describe('unreadable barcodes', () => {
    it.each([
      ['a damaged PDF-417', pdf417(BC_DL_BARCODE_S.replace('00S00023254?', 'S00023254?'))],
      ['an AAMVA PDF-417', pdf417('@\n\u001e\rANSI 636028090002DL00410278ZV03190008DLDAQ1234567\n')],
      ['a serial read as a PDF-417', pdf417('S00023254')],
      ['a code-39 of digits only', code39('123456789')],
      ['a code-39 with no value', code39(undefined)],
      ['a code-128 with an empty value', code128('')],
      ['a QR code', { type: 'qr-code', value: 'A12345678' } as ScanableCode],
    ])('keeps scanning on %s until it has failed repeatedly, then asks about the card', async (_, unreadable) => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1, [unreadable])).not.toContain(true)
      expect(navigationMock().navigate).not.toHaveBeenCalled()

      expect(await scan([unreadable])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('never changes the path on a single failed read', async () => {
      await renderScreen()

      expect(await scan([damaged])).toBe(false)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it('counts a batch with several unreadable codes as one attempt', async () => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1, [damaged, damaged, damaged])).not.toContain(true)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it('completes on a good scan just before the attempts run out', async () => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1)).not.toContain(true)
      expect(await scan([serial, licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it('reads the serial when an unreadable code comes before it in the batch', async () => {
      await renderScreen()

      expect(await scan([damaged, serial])).toBe(false)
      expect(await scan([licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('keeps counting once half the card has decoded, so a half-read card still asks about the card', async () => {
      await renderScreen()

      expect(await scan([serial, damaged])).toBe(false)
      expect(await failTimes(ATTEMPTS - 2)).not.toContain(true)
      expect(navigationMock().navigate).not.toHaveBeenCalled()

      expect(await scan([damaged])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('completes a half-read card when the other half decodes before the attempts run out', async () => {
      await renderScreen()

      expect(await scan([serial, damaged])).toBe(false)
      expect(await failTimes(ATTEMPTS - 2)).not.toContain(true)

      expect(await scan([licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it.each([
      ['only the serial', () => serial],
      ['only the licence', () => licence],
    ])(
      'counts an attempt that reads %s with nothing failing, so a card whose other barcode is never seen still asks',
      async (_, half) => {
        await renderScreen()

        expect(await failTimes(ATTEMPTS - 1, [half()])).not.toContain(true)
        expect(navigationMock().navigate).not.toHaveBeenCalled()

        expect(await scan([half()])).toBe(true)
        expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
        expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
        expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
      }
    )

    it('counts an empty attempt', async () => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1, [])).not.toContain(true)
      expect(await scan([])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
    })

    it('logs a half-read card with no decode failures as attempts with no failure reasons', async () => {
      const infoSpy = jest.spyOn(bifoldLoggerInstance, 'info').mockImplementation(() => undefined)
      try {
        await renderScreen()

        await failTimes(ATTEMPTS, [serial])

        expect(infoSpy).toHaveBeenCalledWith(
          '[DecodeBarcodes] Repeated failed scans, asking whether the citizen has a BC Services Card',
          {
            failedAttempts: ATTEMPTS,
            failureReasons: { damaged: 0, unsupported: 0 },
            hasSerial: true,
            hasCard: false,
          }
        )
      } finally {
        infoSpy.mockRestore()
      }
    })

    it('ignores an unreadable code between the licence and the serial', async () => {
      await renderScreen()

      expect(await scan([licence])).toBe(false)
      expect(await scan([damaged])).toBe(false)
      expect(await scan([serial])).toBe(true)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
    })

    it('skips an unknown code with no hook call, but still counts the incomplete attempt', async () => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1, [unknown])).not.toContain(true)
      expect(navigationMock().navigate).not.toHaveBeenCalled()

      expect(await scan([unknown])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('counts an unreadable code that follows an unknown one', async () => {
      await renderScreen()

      expect(await failTimes(ATTEMPTS - 1, [unknown, damaged])).not.toContain(true)
      expect(await scan([unknown, damaged])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
    })

    it('logs the question with attempt counts and failure reasons only', async () => {
      const infoSpy = jest.spyOn(bifoldLoggerInstance, 'info').mockImplementation(() => undefined)
      try {
        await renderScreen()

        await scan([serial, damaged])
        await failTimes(ATTEMPTS - 2, [code39('123456789')])
        await scan([damaged, damaged])

        expect(infoSpy).toHaveBeenCalledWith(
          '[DecodeBarcodes] Repeated failed scans, asking whether the citizen has a BC Services Card',
          {
            failedAttempts: ATTEMPTS,
            failureReasons: { damaged: 3, unsupported: ATTEMPTS - 2 },
            hasSerial: true,
            hasCard: false,
          }
        )
        const logged = JSON.stringify(infoSpy.mock.calls)
        for (const sensitive of ['K12345678', '123456789', 'S00023254']) {
          expect(logged).not.toContain(sensitive)
        }
      } finally {
        infoSpy.mockRestore()
      }
    })
  })

  describe('when a complete card has no DCN', () => {
    // A 1D value that passes the loose serial check but is not a DCN (no 9-character letter + 8 digits).
    const notDcnSerial = code128('AB1234567')

    it('routes to the card scanning error without asking the backend when neither barcode has a DCN', async () => {
      await renderScreen()

      expect(await scan([notDcnSerial, otherLicence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('asks the backend when only the PDF-417 has a DCN', async () => {
      await renderScreen()

      expect(await scan([notDcnSerial, licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'AB1234567',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    it('asks the backend when only the 1D serial is a DCN', async () => {
      await renderScreen()

      expect(await scan([serial, otherLicence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it('stays locked, so the same card is not checked again on later frames', async () => {
      await renderScreen()

      await scan([notDcnSerial, otherLicence])
      expect(await scan([notDcnSerial, otherLicence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
    })
  })

  describe('when the backend says the card is not a BC Services Card', () => {
    beforeEach(() => {
      mockHandleScanCardBarcodes.mockResolvedValue({ kind: 'unknownCardType' })
    })

    it('routes to the unknown card type screen', async () => {
      await renderScreen()

      expect(await scan([serial, licence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.UnknownCardType)
      expect(navigationMock().navigate).not.toHaveBeenCalledWith(BCSCScreens.CardScanningError)
    })

    it('stays locked, so the same card is not sent again on later frames', async () => {
      await renderScreen()

      await scan([serial, licence])
      expect(await scan([serial, licence])).toBe(true)
      expect(await scan([serial, licence])).toBe(true)

      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
    })

    it('does not ask the backend before both barcodes are read', async () => {
      await renderScreen()

      expect(await scan([licence])).toBe(false)
      expect(await scan([pdf417(BC_COMBO_BARCODE_K)])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })
  })

  describe('once a scan has finished', () => {
    it('ignores every later batch after a completed pair', async () => {
      await renderScreen()

      expect(await scan([serial, licence])).toBe(true)
      expect(await scan([damaged])).toBe(true)
      expect(await scan([serial, licence])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
    })

    it('ignores every later batch after routing to the card scanning error', async () => {
      await renderScreen()

      await failTimes(ATTEMPTS)
      expect(await scan([serial, licence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })
  })

  describe('when handling the scanned card fails', () => {
    // The logger is the shared bifold instance; silence the expected error.
    const errorSpy = jest.spyOn(bifoldLoggerInstance, 'error').mockImplementation(() => undefined)

    beforeEach(() => {
      mockHandleScanCardBarcodes.mockRejectedValue(
        new Error('handleScanCardBarcodes: License birthdate is missing or invalid')
      )
    })

    afterAll(() => {
      errorSpy.mockRestore()
    })

    it('routes to the card scanning error', async () => {
      await renderScreen()

      expect(await scan([serial, licence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledWith(BCSCScreens.CardScanningError)
    })

    it('stays locked, so the same card is not retried and logged on every later frame', async () => {
      await renderScreen()

      await scan([serial, licence])
      expect(await scan([serial, licence])).toBe(true)
      expect(await scan([serial, licence])).toBe(true)

      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
    })

    it('leaves the routing to the authorization service when it has already handled the error', async () => {
      const handled = new AppError(
        'Device authorization failed',
        { category: ErrorCategory.GENERAL, appEvent: AppEventCode.CARD_EXPIRED, statusCode: 5000 },
        { cause: new Error('card_expired'), track: false }
      )
      handled.handled = true
      mockHandleScanCardBarcodes.mockRejectedValue(handled)
      await renderScreen()

      expect(await scan([serial, licence])).toBe(true)
      expect(await scan([serial, licence])).toBe(true)

      expect(navigationMock().navigate).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
    })

    describe('when the handled error left the user on the scanner (an alert)', () => {
      const alerted = () => {
        const error = new AppError(
          'Server error',
          { category: ErrorCategory.GENERAL, appEvent: AppEventCode.GENERAL, statusCode: 500 },
          { cause: new Error('server_error'), track: false }
        )
        error.handled = true
        return error
      }

      it('does not offer Try Again before a scanned card fails', async () => {
        const { queryByTestId } = await renderScreen()

        expect(queryByTestId(testIdWithKey(TestIds.verify.scanSerial.retryCamera))).toBeNull()
      })

      it('offers Try Again, which unlocks the scanner so the card can be sent again', async () => {
        mockHandleScanCardBarcodes.mockRejectedValueOnce(alerted())
        const { getByTestId, queryByTestId } = await renderScreen()

        await scan([serial, licence])
        const retry = getByTestId(testIdWithKey(TestIds.verify.scanSerial.retryCamera))

        fireEvent.press(retry)
        expect(queryByTestId(testIdWithKey(TestIds.verify.scanSerial.retryCamera))).toBeNull()

        expect(await scan([serial, licence])).toBe(true)
        expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(2)
      })
    })
  })

  it('does not route to the card scanning error when the card authorizes', async () => {
    await renderScreen()

    await scan([serial, licence])

    expect(navigationMock().navigate).not.toHaveBeenCalled()
  })

  describe('starting over', () => {
    // While the camera has failed the screen does not render CodeScanningCamera, so the mock only
    // recaptures onCodeScanned after Try Again remounts it.
    const tryAgain = ({ getByTestId }: Awaited<ReturnType<typeof renderScreen>>) => {
      act(() => {
        mockCamera.onError?.()
      })
      fireEvent.press(getByTestId(testIdWithKey(TestIds.verify.scanSerial.retryCamera)))
    }

    it('forgets the serial on Try Again', async () => {
      const screen = await renderScreen()

      expect(await scan([serial])).toBe(false)
      tryAgain(screen)

      expect(await scan([licence])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('resets the failed attempts on Try Again', async () => {
      const screen = await renderScreen()

      await failTimes(ATTEMPTS - 1)
      tryAgain(screen)

      // Without the reset, the first of these would ask about the card.
      await failTimes(ATTEMPTS - 1)
      expect(navigationMock().navigate).not.toHaveBeenCalled()
    })

    it('forgets the card on Try Again', async () => {
      const screen = await renderScreen()

      expect(await scan([licence])).toBe(false)
      tryAgain(screen)

      expect(await scan([serial])).toBe(false)
      expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
    })

    it('scans again after routing to the card scanning error and Try Again', async () => {
      const screen = await renderScreen()

      await failTimes(ATTEMPTS)
      tryAgain(screen)

      expect(await scan([serial, licence])).toBe(true)
      expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledWith(
        'K12345678',
        expect.objectContaining({ birthDate: SERIAL_BIRTH_DATE })
      )
    })

    describe('when the screen regains focus', () => {
      type FocusEffect = () => void | (() => void)
      const focusEffects = new Map<FocusEffect, void | (() => void)>()

      beforeEach(() => {
        focusEffects.clear()
        mockUseFocusEffect.mockImplementation((effect: FocusEffect) => {
          React.useEffect(() => {
            focusEffects.set(effect, effect())
            return () => {
              focusEffects.get(effect)?.()
              focusEffects.delete(effect)
            }
          }, [effect])
        })
      })

      afterEach(() => {
        mockUseFocusEffect.mockImplementation(() => undefined)
      })

      const refocusScreen = () =>
        act(() => {
          for (const [effect, cleanup] of Array.from(focusEffects)) {
            cleanup?.()
            focusEffects.set(effect, effect())
          }
        })

      it('forgets a partial scan', async () => {
        await renderScreen()

        expect(await scan([serial])).toBe(false)
        refocusScreen()

        expect(await scan([licence])).toBe(false)
        expect(mockHandleScanCardBarcodes).not.toHaveBeenCalled()
      })

      it('resets the failed attempts, so returning from the error screen starts the count again', async () => {
        await renderScreen()

        await failTimes(ATTEMPTS)
        expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
        refocusScreen()

        expect(await failTimes(ATTEMPTS - 1)).not.toContain(true)
        expect(navigationMock().navigate).toHaveBeenCalledTimes(1)
        expect(await scan([damaged])).toBe(true)
        expect(navigationMock().navigate).toHaveBeenCalledTimes(2)
      })

      it('scans a new pair after a completed one', async () => {
        await renderScreen()

        expect(await scan([serial, licence])).toBe(true)
        refocusScreen()

        expect(await scan([otherSerial, otherLicence])).toBe(true)
        expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(2)
        expect(mockHandleScanCardBarcodes).toHaveBeenLastCalledWith(
          'A06198657',
          expect.objectContaining({ birthDate: OTHER_BIRTH_DATE })
        )
      })
    })
  })

  describe('while a hook call is still in flight', () => {
    const deferred = () => {
      let resolve: () => void = () => undefined
      const promise = new Promise<{ kind: 'authorized' }>((res) => {
        resolve = () => res({ kind: 'authorized' })
      })
      return { promise, resolve }
    }

    // The framing outline turns green once the screen locks; it only renders after the container is laid out.
    const outlineColor = (screen: Awaited<ReturnType<typeof renderScreen>>) => {
      return screen.UNSAFE_getAllByType(Rect).find((rect) => rect.props.stroke)?.props.stroke
    }

    const layOut = (screen: Awaited<ReturnType<typeof renderScreen>>) => {
      const container = screen.UNSAFE_root.findAll((node) => typeof node.props.onLayout === 'function')[0]
      act(() => {
        container.props.onLayout({ nativeEvent: { layout: { width: 300, height: 500 } } })
      })
    }

    // Starts a scan without awaiting it, so the test can act while the hook call is pending.
    const startScan = (codes: ScanableCode[]) => {
      let pending: Promise<void | boolean> = Promise.resolve()
      act(() => {
        pending = mockCamera.onCodeScanned?.(codes) ?? Promise.resolve()
      })
      return pending
    }

    it('locks for a completed pair before the hook call settles', async () => {
      const screen = await renderScreen()
      layOut(screen)
      const before = outlineColor(screen)
      expect(before).not.toBe('#00FF00')
      const inFlight = deferred()
      mockHandleScanCardBarcodes.mockReturnValueOnce(inFlight.promise)

      const first = startScan([serial, licence])

      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(outlineColor(screen)).toBe('#00FF00')
      expect(await scan([serial, licence])).toBe(true)
      expect(await scan([damaged])).toBe(true)
      expect(mockHandleScanCardBarcodes).toHaveBeenCalledTimes(1)
      expect(navigationMock().navigate).not.toHaveBeenCalled()

      await act(async () => {
        inFlight.resolve()
        await first
      })
      expect(await first).toBe(true)
    })
  })

  describe('logging', () => {
    it('never logs the serial, the card number, the health number or the raw barcode', async () => {
      await renderScreen()

      await scan([serial, pdf417(BC_COMBO_BARCODE_K)])

      const loggedArguments = JSON.stringify(debugSpy.mock.calls)
      for (const sensitive of ['K00023254', '9123456789', 'K12345678', BC_COMBO_BARCODE_K]) {
        expect(loggedArguments).not.toContain(sensitive)
      }
    })

    it('logs each decoded barcode with its type and source only', async () => {
      await renderScreen()

      await scan([serial, pdf417(BC_COMBO_BARCODE_K)])

      expect(debugSpy).toHaveBeenCalledWith('[DecodeBarcodes] Decoded barcode metadata:', {
        type: 'code-39',
        source: '1d',
      })
      expect(debugSpy).toHaveBeenCalledWith('[DecodeBarcodes] Decoded barcode metadata:', {
        type: 'pdf-417',
        source: 'pdf417',
      })
    })

    it('logs a failed decode with its type and reason only', async () => {
      await renderScreen()

      await scan([damaged])

      expect(debugSpy).toHaveBeenCalledWith('[DecodeBarcodes] Failed to decode barcode', {
        type: 'pdf-417',
        reason: 'damaged',
      })
    })

    it('logs that an unknown barcode was skipped, with no payload', async () => {
      await renderScreen()

      await scan([unknown])

      expect(debugSpy).toHaveBeenCalledWith('[DecodeBarcodes] Skipping unknown barcode')
    })
  })
})
