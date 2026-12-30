import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { useCardInfo } from '@/bcsc-theme/state/card-info/useCardInfo'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { getProvinceCode } from '@/bcsc-theme/utils/address-utils'
import { BC_SERVICES_CARD_BARCODE, DRIVERS_LICENSE_BARCODE, OLD_BC_SERVICES_CARD_BARCODE } from '@/constants'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useMemo, useRef } from 'react'
import { EvidenceType } from 'react-native-bcsc-core'
import { BarcodeFormat } from 'react-native-vision-camera-barcode-scanner'
import { DeviceAuthorizationResponse, DeviceVerificationOption } from '../api/hooks/useAuthorizationApi'
import { ScannedCardAuthorizationResult, useAuthorizationService } from '../services/hooks/useAuthorizationService'
import { useAccountFlags } from '../state/account-flags/useAccountFlags'
import { useDeviceCodes } from '../state/device-codes/useDeviceCodes'
import { EvidenceEntry } from '../state/evidence/selectors'
import { useEvidence } from '../state/evidence/useEvidence'
import { useNonBCSCIdentity } from '../state/non-bcsc-identity/useNonBCSCIdentity'
import { BCSCScreens, BCSCVerifyStackParams } from '../types/navigators'
import { buildBarcodePayload } from '../utils/barcode'
import {
  decodeCardBarcode,
  DriversLicenseMetadata,
  ScanableCode,
  toDriversLicenseMetadata,
} from '../utils/card-barcode-decoder'
import { getResumeStepRoute } from '../utils/resume-step-route'
import { useDeviceAuthorizationRecovery } from './useDeviceAuthorizationRecovery'

// One array shared across every render: a new array would recreate the native scanner output and reconfigure the camera
const CARD_CODE_TYPES = [
  BC_SERVICES_CARD_BARCODE,
  OLD_BC_SERVICES_CARD_BARCODE,
  DRIVERS_LICENSE_BARCODE,
] satisfies BarcodeFormat[]

/**
 * Custom hook to handle card scanning logic for BCSC cards.
 *
 * API: Includes some oppioniated default handlers for common scanning scenarios.
 * 	- scanCard: Function to handle the scanning of a card.
 * 	- handleScanCardBarcodes: Asks the backend whether a card read with both barcodes is a BC Services Card.
 * 	- handleScanBCServicesCard: Default function to handle BCSC card scanning (BCSC serial only).
 *
 * Paths:
 * 	1. Card has serial and license metadata (both barcodes)
 * 		 Outcome: POST /device/barcodes → setup steps if a BC Services Card, otherwise the caller routes it
 *
 *  2. Card has serial but no license metadata (BCSC card with single barcode)
 *  	 Outcome: validate serial → save serial → navigate to enter birthdate
 *
 *  3. Card has only license metadata (DL card barcode)
 *  	 Outcome: navigate to manual serial entry with prefilled license metadata
 *
 *  4. Card has neither serial nor license metadata
 *  	 Outcome: unknown?
 */
export const useCardScanner = () => {
  const authorizationService = useAuthorizationService()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const [store] = useStore<BCState>()
  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  // useCardScanner is shared between ScanSerialScreen and EvidenceCaptureScreen, so the
  // originating screen for recovery purposes is whichever one currently renders this hook.
  const route = useRoute<RouteProp<BCSCVerifyStackParams>>()
  const attemptWithRecovery = useDeviceAuthorizationRecovery()
  const scannerEnabledRef = useRef(true)
  const { updateSerialAndBirthdate, updateCardProcess } = useCardInfo()
  const { additionalEvidence, removeEvidenceByType, clearAdditionalEvidence } = useEvidence()
  const { updateDeviceCodes } = useDeviceCodes()
  const { updateEmail } = useAccountFlags()
  const { updateUserMetadata } = useNonBCSCIdentity()
  const { updateVerificationOptions } = useVerificationRequest()

  /**
   * Applies a successful device authorization to secure storage and reroutes the
   * user into the setup flow. Shared by the combo (serial + birthdate) and the
   * barcodes (`/device/barcodes`) authorization paths.
   *
   * @param deviceAuth - The device authorization response from the backend.
   * @param scanned - The serial and birthdate read off the card.
   * @param keptEvidence - The IDs on file once the caller has settled them. The resume route
   *   reads them, so they must already be what the store holds.
   */
  const applyDeviceAuthorization = useCallback(
    async (
      deviceAuth: DeviceAuthorizationResponse,
      scanned: { serial: string; birthdate?: Date },
      keptEvidence: EvidenceEntry[] = additionalEvidence
    ) => {
      await updateEmail({
        emailAddress: deviceAuth.verified_email,
        isEmailVerified: !!deviceAuth.verified_email,
      })

      await updateDeviceCodes({
        deviceCode: deviceAuth.device_code,
        userCode: deviceAuth.user_code,
        deviceCodeExpiresAt: new Date(Date.now() + deviceAuth.expires_in * 1000),
      })

      await updateCardProcess(deviceAuth.process)
      await updateVerificationOptions(deviceAuth.verification_options.split(' ') as DeviceVerificationOption[])

      // Build a predicted store snapshot reflecting the dispatches above so the
      // resume route honours the freshly-set deviceCode / cardProcess / email
      // and the IDs left on file.
      const predictedStore: BCState = {
        ...store,
        bcscSecure: {
          ...store.bcscSecure,
          serial: scanned.serial,
          birthdate: scanned.birthdate,
          emailAddress: deviceAuth.verified_email,
          isEmailVerified: !!deviceAuth.verified_email,
          deviceCode: deviceAuth.device_code,
          userCode: deviceAuth.user_code,
          deviceCodeExpiresAt: new Date(Date.now() + deviceAuth.expires_in * 1000),
          cardProcess: deviceAuth.process,
          additionalEvidenceData: keptEvidence,
        },
      }
      navigation.reset({ index: 0, routes: [getResumeStepRoute(predictedStore)] })
    },
    [
      updateEmail,
      updateDeviceCodes,
      updateCardProcess,
      updateVerificationOptions,
      navigation,
      store,
      additionalEvidence,
    ]
  )

  /**
   * Card scanner handler for a card read with both barcodes (1D serial and PDF-417). Asks the
   * backend, via POST `/device/barcodes`, whether it is a BC Services Card. The app holds no
   * card-type rules: a BC Services Card is authorized and the user rerouted into setup; anything
   * else resolves as `unknownCardType` for the caller to route.
   *
   * Card-status failures (expired, cancelled, …) are surfaced by the authorization service and
   * rethrown, as is any other failure.
   *
   * @param bcscSerial - The serial decoded from the card's 1D barcode.
   * @param license - The metadata decoded from the card's PDF-417 barcode.
   * @returns The backend's answer for the card.
   */
  const handleScanCardBarcodes = useCallback(
    async (bcscSerial: string, license: DriversLicenseMetadata): Promise<ScannedCardAuthorizationResult> => {
      if (!license.birthDate || Number.isNaN(license.birthDate.getTime())) {
        // Should never happen, probably a decoder error
        throw new Error('handleScanCardBarcodes: License birthdate is missing or invalid')
      }

      const scannedCard = { serial: bcscSerial, birthdate: license.birthDate }
      const result = await attemptWithRecovery(
        () =>
          authorizationService.authorizeDeviceFromScannedCard(buildBarcodePayload(bcscSerial, license), scannedCard),
        route.name
      )

      if (result.kind === 'authorized') {
        await updateSerialAndBirthdate(scannedCard)
        await applyDeviceAuthorization(result.deviceAuth, scannedCard)
      }

      logger.info('[CardScanner] Scanned card checked against /device/barcodes', { result: result.kind })
      return result
    },
    [authorizationService, attemptWithRecovery, route.name, updateSerialAndBirthdate, applyDeviceAuthorization, logger]
  )

  /**
   * Settles the IDs collected in the Non-BCSC flow once a card photographed there turns out to be a
   * BC Services Card, moving the device to that card's own process (as v3 does). The entry the card
   * was photographed under always goes: it holds the card itself, not another ID. A non-photo card
   * keeps the IDs completed before it, since one with a photo is the photo ID that card still needs.
   * A photo card is verified without additional IDs, so none are kept.
   *
   * @param process - The card process the device now follows.
   * @param photographedAs - The ID type the card was photographed under.
   * @returns The IDs kept.
   */
  const settleEvidenceForCardProcess = useCallback(
    async (process: CardProcess, photographedAs: EvidenceType): Promise<EvidenceEntry[]> => {
      if (process === CardProcess.BCSCNonPhoto) {
        return removeEvidenceByType(photographedAs)
      }

      await clearAdditionalEvidence()
      return []
    },
    [removeEvidenceByType, clearAdditionalEvidence]
  )

  /**
   * Non-BCSC flow handler: ask the backend whether the scanned barcodes belong
   * to a real BC Services Card via POST `/device/barcodes`. The backend owns the
   * discrimination (matching v3): a real BCSC is authorized and the user is
   * rerouted into setup; any other card (PR card, passport, …) resolves to
   * `false` so the caller keeps capturing it as evidence — no "Card not found".
   *
   * Only call this when the card presents BOTH a serial (1D) and AAMVA (2D)
   * barcode — the only combination the backend can match.
   *
   * @param bcscSerial - The serial decoded from the card's 1D (CODE_128) barcode.
   * @param license - The metadata decoded from the card's 2D (PDF-417) barcode.
   * @param photographedAs - The ID type the card is being photographed under.
   * @returns true if the scanned card is a BC Services Card
   */
  const handleScanBarcodes = useCallback(
    async (bcscSerial: string, license: DriversLicenseMetadata, photographedAs: EvidenceType): Promise<boolean> => {
      logger.info(
        '[CardScanner] Non-BCSC flow: querying /device/barcodes to check if the scanned card is a BC Services Card'
      )

      const deviceAuth = await attemptWithRecovery(
        () =>
          authorizationService.authorizeDeviceWithBarcodes(buildBarcodePayload(bcscSerial, license), {
            skipErrorHandling: true,
          }),
        route.name
      )
      await updateSerialAndBirthdate({ serial: bcscSerial, birthdate: license.birthDate })
      // Settled before routing, which resumes the user from the IDs left on file
      const keptEvidence = await settleEvidenceForCardProcess(deviceAuth.process, photographedAs)
      await applyDeviceAuthorization(deviceAuth, { serial: bcscSerial, birthdate: license.birthDate }, keptEvidence)
      logger.info('[CardScanner] Scanned card matched a BC Services Card; switching to setup')
      return true
    },
    [
      authorizationService,
      attemptWithRecovery,
      route.name,
      updateSerialAndBirthdate,
      settleEvidenceForCardProcess,
      applyDeviceAuthorization,
      logger,
    ]
  )

  /**
   * Default handler for BCSC card scanning (BCSC serial only).
   *
   * @param bcscSerial - The BCSC card serial number.
   * @returns A promise that resolves when the scanning process is complete.
   */
  const handleScanBCServicesCard = useCallback(
    async (bcscSerial: string) => {
      await updateSerialAndBirthdate({ serial: bcscSerial })
      navigation.reset({ index: 0, routes: [{ name: BCSCScreens.EnterBirthdate }] })
    },
    [updateSerialAndBirthdate, navigation]
  )

  /**
   * Default handler for driver's license scanning (license metadata only).
   *
   * @param license - The driver's license metadata.
   * @returns A promise that resolves when the scanning process is complete.
   */
  const handleScanDriversLicense = useCallback(
    async (license: DriversLicenseMetadata) => {
      const province = getProvinceCode(license.province)

      await updateUserMetadata({
        name: {
          first: license.firstName,
          last: license.lastName,
          middle: license.middleNames,
        },
        // Only Canadian addresses are supported; leave any other address for the user to enter. It goes as
        // undefined rather than left out, which would keep an address saved earlier.
        address: province
          ? {
              streetAddress: license.streetAddress,
              streetAddress2: license.streetAddress2,
              postalCode: license.postalCode,
              city: license.city,
              province,
              country: 'CA' as const,
            }
          : undefined,
      })

      // Save birthdate from barcode so downstream screens can prepopulate
      if (license.birthDate && !Number.isNaN(license.birthDate.getTime())) {
        await updateSerialAndBirthdate({ birthdate: license.birthDate })
      }
    },
    [updateUserMetadata, updateSerialAndBirthdate]
  )

  /**
   * Starts the scanning process by setting the scan enabled flag.
   * This allows scans to be processed.
   */
  const startScan = () => {
    scannerEnabledRef.current = true
  }

  /**
   * Completes the scanning process by setting the scan enabled flag.
   * This prevents further scans from being processed.
   */
  const completeScan = () => {
    scannerEnabledRef.current = false
  }

  /**
   * Handles the scanning of a card by processing the scanned barcodes.
   *
   * Note: On iOS it make take multiple attempts to scan both barcodes on a combo card.
   * The scanning process will stop after the first successful scan to prevent duplicate processing.
   * We could improve this by setting a default minimum scan attempts or a timeout if needed.
   *
   * @param barcodes - An array of scanned barcodes.
   * @param handleScannedCardData - A callback function to handle the scanned card data.
   * @returns A promise that resolves when the scanning process is complete.
   */
  const handleCardScan = useCallback(
    async (
      barcodes: ScanableCode[],
      handleScannedCardData: (bcscSerial: string | null, license: DriversLicenseMetadata | null) => Promise<void> | void
    ) => {
      // Prevent multiple scans from being processed
      if (!scannerEnabledRef.current) {
        return
      }

      // Combo cards have two barcodes, so we need to process all scanned codes
      // to ensure we capture both the serial and license metadata if present
      // Until the serial comes from the 1D only, a 2D DCN still sets it, and callers see it on the licence too.
      let licenseMetadata: (DriversLicenseMetadata & { bcscSerial?: string }) | null = null
      let bcscSerial: string | null = null

      for (const code of barcodes) {
        if (__DEV__) {
          logger.debug(`[CardScanner] decoding barcode`, { type: code.type })
        }
        const decoded = decodeCardBarcode(code)

        if (decoded.source === 'failure') {
          // This is usually from a barcode that was partially out of frame
          logger.debug(`[CardScanner] Failed to decode scanned barcode`, { type: code.type, reason: decoded.reason })
          continue
        }

        logger.debug(`[CardScanner] Decoded barcode metadata:`, { type: code.type, source: decoded.source })

        switch (decoded.source) {
          case 'pdf417': {
            const license = toDriversLicenseMetadata(decoded.card)
            const { dcn } = decoded.card
            if (dcn) {
              bcscSerial = dcn
            }
            licenseMetadata = dcn ? { ...license, bcscSerial: dcn } : license
            break
          }
          case '1d':
            bcscSerial = decoded.serial
            break
        }
      }

      await handleScannedCardData(bcscSerial, licenseMetadata)
    },
    [logger]
  )

  return useMemo(
    () => ({
      scanCard: handleCardScan,
      startScan,
      completeScan,
      handleScanCardBarcodes,
      handleScanBarcodes,
      handleScanBCServicesCard,
      handleScanDriversLicense,
      codeTypes: CARD_CODE_TYPES,
    }),
    [handleCardScan, handleScanBarcodes, handleScanBCServicesCard, handleScanCardBarcodes, handleScanDriversLicense]
  )
}
