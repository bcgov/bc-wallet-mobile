import { Timeouts } from '../../../src/constants.js'
import { completeOnboarding } from '../../../src/flows/onboarding.js'
import { chooseAddAccount, openSerialScanner, startVerification } from '../../../src/flows/verify.js'
import { canInjectCardBarcodes, injectCode39 } from '../../../src/helpers/camera.js'
import { CardScanningErrorScreen } from '../../../src/screens/verify.js'

/**
 * Scan journey: the card-serial scanner, driven by a barcode that is not a BC Services Card.
 *
 * The generic Android barcode-scanning checkpoint, and the only one that exercises the SERIAL screen —
 * the app's second scanner surface, distinct from the evidence-capture one the reroute journeys use.
 * It has its own camera configuration (2× zoom, a multi-reading lock) and its own decoder path, so a
 * green evidence-capture scan says nothing about it.
 *
 * A digits-only code is the right payload: it decodes cleanly yet matches no BCSC serial shape
 * (`letters then digits`) and no AAMVA licence, so the decoder declines it and every scan of it counts
 * as a failed attempt. A single failure never changes the path: the scanner resets and reads the same
 * injected image again, and after `FAILED_SCAN_ATTEMPTS_BEFORE_ASKING` (5) failed attempts the app
 * routes to CardScanningError. The static injection supplies the repeats — the test does nothing
 * between them.
 *
 * ANDROID + SAUCE ONLY: iOS decodes in the OS from metadata Sauce synthesizes for QR alone, so an
 * injected 1D code can never fire there.
 *
 * ONE JOURNEY PER SESSION: the error screen's way on (Use another ID) sets a non-BCSC card process that
 * survives "Restart verification". Its Scan again / Enter manually exits are not covered yet — leaving
 * through either needs a blank frame injected first, or the same code fails five more times and
 * returns here.
 */

/**
 * Digits only — no letter prefix, so it fails `parseLooseSerial` and is not a serial; not AAMVA either.
 * Decodable on purpose: an UNdecodable code proves only that something was detected.
 */
const NON_SERIAL_BARCODE = '123456789'

describe('Scan journey: unrecognised barcode at the serial scanner', () => {
  before(function () {
    if (!canInjectCardBarcodes()) {
      return this.skip()
    }
  })

  it('onboards and opens the serial scanner', async () => {
    await completeOnboarding()
    await startVerification()
    await chooseAddAccount()
    await openSerialScanner()
  })

  it('routes to Card Scanning Error after repeated scans of a code that is not a BC Services Card', async () => {
    // Injected AFTER the scanner is up, reversing the usual inject-first rule: a code already in the
    // feed can reach the error screen before `openSerialScanner` ever sees ScanSerial. A torn
    // transition frame that decodes to no value counts as a failed attempt too, so the assertion holds.
    await injectCode39(NON_SERIAL_BARCODE)
    // Generous: five lock-and-reset cycles through the 2× zoom, each needing several clean readings.
    await CardScanningErrorScreen.expectVisible(Timeouts.CARD_SCAN)
  })
})
