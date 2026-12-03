import { birthdateLockoutResetAction, getGlobalAlertMap } from '@/bcsc-theme/api/clientErrorPolicies'
import useApi from '@/bcsc-theme/api/hooks/useApi'
import {
  AuthorizeDeviceUnknownBCSCConfig,
  DeviceAuthorizationResponse,
} from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { DeviceAuthorizationError } from '@/bcsc-theme/features/verify/deviceAuthorizationError'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { parseBirthdateToLocalDate } from '@/bcsc-theme/utils/birthdate'
import { AppError, isAppError, isHandledAppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { AppEventCode } from '@/events/appEventCode'
import { useAlerts } from '@/hooks/useAlerts'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useMemo } from 'react'
import type { BarcodePayload } from 'react-native-bcsc-core'
import { useRateLimit } from './useRateLimit'

// Codes routed to the generic title/description/link-out-button DeviceAuthorizationErrorScreen.
const DEVICE_AUTHORIZATION_ERROR_MAP: Partial<Record<AppEventCode, DeviceAuthorizationError>> = {
  [AppEventCode.INVALID_PARAMETER]: DeviceAuthorizationError.InvalidParameter,
  [AppEventCode.CARD_INACTIVE]: DeviceAuthorizationError.CardInactive,
  [AppEventCode.CARD_REPLACED]: DeviceAuthorizationError.CardReplaced,
  [AppEventCode.CARD_CANCELLED]: DeviceAuthorizationError.CardCancelled,
  [AppEventCode.CARD_RENEWED]: DeviceAuthorizationError.CardRenewed,
  [AppEventCode.CARD_PROBLEM]: DeviceAuthorizationError.CardProblem,
  [AppEventCode.ADDITIONAL_CARD]: DeviceAuthorizationError.AdditionalCard,
  [AppEventCode.CARD_EXPIRED]: DeviceAuthorizationError.CardExpired,
  [AppEventCode.CARD_NOT_FOUND]: DeviceAuthorizationError.MismatchedSerial,
  // Per IAS, only returned for the non-BCSC (authorizeDeviceWithUnknownBCSC) flow.
  [AppEventCode.UNDER_MINIMUM_AGE]: DeviceAuthorizationError.UnderMinimumAge,
  [AppEventCode.OVER_MAXIMUM_AGE]: DeviceAuthorizationError.OverMaximumAge,
  [AppEventCode.TOO_MANY_MOBILE_CARDS]: DeviceAuthorizationError.TooManyMobileCards,
}

/** The backend's answer for a card scanned on the card scanner. */
export type ScannedCardAuthorizationResult =
  | { kind: 'authorized'; deviceAuth: DeviceAuthorizationResponse }
  | { kind: 'unknownCardType' }

/** The card details sent with an authorize call, shown on the card error screen if the backend rejects them. */
export interface RejectedCardDetails {
  serial?: string
  birthdate?: Date
}

export interface AuthorizationServiceCallOptions {
  /**
   * Skip this service's error handling and rethrow the error
   * Barcode scanning is an example of a flow that will handle errors on it's own
   */
  skipErrorHandling?: boolean
}

export interface AuthorizeDeviceOptions extends AuthorizationServiceCallOptions {
  cardNotFoundToScanningError?: boolean
}

/**
 * A helper function to search for a technical message in a given map of app event codes
 *
 * returns the value of the matched message or undefined
 */
const findByTechnicalMessage = <T,>(
  technicalMessage: string | null,
  map: Partial<Record<AppEventCode, T>>
): T | undefined => {
  if (!technicalMessage) {
    return undefined
  }

  const matchedEvent = (Object.keys(map) as AppEventCode[]).find((appEvent) => technicalMessage.includes(appEvent))
  return matchedEvent ? map[matchedEvent] : undefined
}

const isCardAdd = (serial?: string, birthdate?: Date) => Boolean(serial && birthdate)

/**
 * Blocks card add during the server's wait, landing where the 503 policy does unless `skipErrorHandling` is set.
 * Only serial + birthdate requests count: QR transfer calls the same endpoint with neither.
 */
const useCardAddRateLimit = (navigation: StackNavigationProp<BCSCVerifyStackParams>) => {
  const { getWait, recordRateLimit } = useRateLimit()

  const assertCardAddAllowed = useCallback(
    (serial?: string, birthdate?: Date, options?: AuthorizationServiceCallOptions) => {
      if (!isCardAdd(serial, birthdate) || getWait(RateLimitedAction.CardAdd).type !== RateLimitWaitType.Waiting) {
        return
      }

      const blocked = AppError.fromErrorDefinition(ErrorRegistry.RETRY_LATER, { track: false })
      if (!options?.skipErrorHandling) {
        navigation.dispatch(birthdateLockoutResetAction())
        blocked.handled = true
      }
      throw blocked
    },
    [getWait, navigation]
  )

  const recordCardAddFailure = useCallback(
    (serial: string | undefined, birthdate: Date | undefined, error: unknown) => {
      if (isCardAdd(serial, birthdate)) {
        recordRateLimit(RateLimitedAction.CardAdd, error)
      }
    },
    [recordRateLimit]
  )

  return { assertCardAddAllowed, recordCardAddFailure }
}

/** Whether `error` is a `card_not_found` that no client error policy has handled yet. */
const isUnhandledCardNotFound = (error: unknown): error is AppError =>
  isAppError(error) && !error.handled && Boolean(error.technicalMessage?.includes(AppEventCode.CARD_NOT_FOUND))

/**
 * Business logic related to device authorization errors and error-screen navigation should be
 * implemented here.
 *
 * @returns Authorization service
 */
export const useAuthorizationService = () => {
  const { authorization: authorizationApi } = useApi()
  const navigation = useNavigation<StackNavigationProp<BCSCVerifyStackParams>>()
  const alerts = useAlerts(navigation)
  const { assertCardAddAllowed, recordCardAddFailure } = useCardAddRateLimit(navigation)

  /**
   * Emits a global alert for the error's appEvent, if one is registered.
   *
   * @param error - The error object to evaluate for alert emission.
   */
  const emitAuthorizationAlert = useCallback(
    (error: unknown) => {
      if (!isAppError(error)) {
        return
      }

      const globalAlertMap = getGlobalAlertMap(alerts)
      const alertHandler = globalAlertMap.get(error.appEvent)

      if (alertHandler) {
        alertHandler(error)
      }
    },
    [alerts]
  )

  /**
   * Matches a device authorization error and navigates to appropriate error screen
   * Anything not matched will emit a global alert
   *
   * @param error - The error thrown by a device authorization api call.
   * @param card - The card details sent with the call, shown on the card error screen.
   */
  const handleAuthorizationError = useCallback(
    (error: unknown, card?: RejectedCardDetails) => {
      if (isHandledAppError(error)) {
        // Already handled by a global client error policy (e.g. invalid_registration_request).
        return
      }

      if (!isAppError(error)) {
        return
      }

      const cardErrorMap = {
        [AppEventCode.CARD_NOT_FOUND]: DeviceAuthorizationError.MismatchedSerial,
        [AppEventCode.INVALID_PARAMETER]: DeviceAuthorizationError.InvalidParameter,
      }
      const birthdate = card?.birthdate && !Number.isNaN(card.birthdate.getTime()) ? card.birthdate : undefined
      const cardDetails = { serial: card?.serial, birthdate: birthdate?.toISOString() }
      const cardErrorType = findByTechnicalMessage(error.technicalMessage, cardErrorMap)
      if (cardErrorType) {
        navigation.navigate(BCSCScreens.VerificationCardError, { errorType: cardErrorType, ...cardDetails })
        error.handled = true
        return
      }

      const deviceAuthErrorType = findByTechnicalMessage(error.technicalMessage, DEVICE_AUTHORIZATION_ERROR_MAP)
      if (deviceAuthErrorType) {
        // Mark error as handled to prevent global alert
        error.handled = true

        // These two errors are handled by VerificationCardErrorScreen
        if (
          deviceAuthErrorType === DeviceAuthorizationError.MismatchedSerial ||
          deviceAuthErrorType === DeviceAuthorizationError.InvalidParameter ||
          deviceAuthErrorType === DeviceAuthorizationError.CardExpired
        ) {
          navigation.navigate(BCSCScreens.VerificationCardError, { errorType: deviceAuthErrorType, ...cardDetails })
          return
        }
        navigation.navigate(BCSCScreens.DeviceAuthorizationError, { errorType: deviceAuthErrorType })
        return
      }
      emitAuthorizationAlert(error)
    },
    [navigation, emitAuthorizationAlert]
  )

  /**
   * Authorizes a device with a known BCSC card
   *
   * @param serial - BCSC serial number
   * @param birthdate - Birth date
   * @param options - Set `skipErrorHandling` to rethrow errors untouched instead of navigating/alerting,
   *   or `cardNotFoundToScanningError` to send `card_not_found` to Card Scanning Error
   */
  const authorizeDevice = useCallback(
    async (
      serial?: string,
      birthdate?: Date,
      options?: AuthorizeDeviceOptions
    ): Promise<DeviceAuthorizationResponse> => {
      assertCardAddAllowed(serial, birthdate, options)

      try {
        return await authorizationApi.authorizeDevice(serial, birthdate)
      } catch (error) {
        recordCardAddFailure(serial, birthdate, error)
        if (options?.skipErrorHandling) {
          throw error
        }
        if (options?.cardNotFoundToScanningError && isUnhandledCardNotFound(error)) {
          error.handled = true
          navigation.navigate(BCSCScreens.CardScanningError)
          throw error
        }
        handleAuthorizationError(error, { serial, birthdate })
        throw error
      }
    },
    [authorizationApi, handleAuthorizationError, navigation, assertCardAddAllowed, recordCardAddFailure]
  )

  /**
   * Authorizes a device with an unknown BCSC card, handling card-status errors.
   *
   * @param config - User information and address for the unknown-card registration
   * @param options - Set `skipErrorHandling` to rethrow errors untouched instead of navigating/alerting
   */
  const authorizeDeviceWithUnknownBCSC = useCallback(
    async (
      config: AuthorizeDeviceUnknownBCSCConfig,
      options?: AuthorizationServiceCallOptions
    ): Promise<DeviceAuthorizationResponse> => {
      try {
        return await authorizationApi.authorizeDeviceWithUnknownBCSC(config)
      } catch (error) {
        if (options?.skipErrorHandling) {
          throw error
        }
        handleAuthorizationError(error, { birthdate: parseBirthdateToLocalDate(config.birthdate) })
        throw error
      }
    },
    [authorizationApi, handleAuthorizationError]
  )

  /**
   * Authorizes a device from scanned card barcodes, handling card-status errors.
   *
   * @param barcodes - Decoded barcodes from the scanned card
   * @param options - Set `skipErrorHandling` to rethrow errors untouched instead of navigating/alerting
   *   — the barcode-scan flow treats a non-match as "not a BCSC, continue" rather than a failure.
   */
  const authorizeDeviceWithBarcodes = useCallback(
    async (
      barcodes: BarcodePayload[],
      options?: AuthorizationServiceCallOptions
    ): Promise<DeviceAuthorizationResponse> => {
      try {
        return await authorizationApi.authorizeDeviceWithBarcodes(barcodes)
      } catch (error) {
        if (options?.skipErrorHandling) {
          throw error
        }
        handleAuthorizationError(error)
        throw error
      }
    },
    [authorizationApi, handleAuthorizationError]
  )

  /**
   * Asks the backend whether a card scanned on the card scanner is a BC Services Card, authorizing
   * the device when it is. The backend owns that decision: the app holds no card-type rules.
   *
   * `card_not_found` resolves as `unknownCardType`, so the caller can offer the non-BCSC flow; here it
   * means "not a BC Services Card", not the serial/birthdate mismatch it means on `/device/devicecode`.
   * Any other failure is surfaced like the other authorize calls and rethrown.
   *
   * @param barcodes - Decoded barcodes from the scanned card
   * @param card - The serial and birthdate read off the card, shown if the backend rejects it.
   */
  const authorizeDeviceFromScannedCard = useCallback(
    async (barcodes: BarcodePayload[], card: RejectedCardDetails): Promise<ScannedCardAuthorizationResult> => {
      try {
        const deviceAuth = await authorizationApi.authorizeDeviceWithBarcodes(barcodes)
        return { kind: 'authorized', deviceAuth }
      } catch (error) {
        if (isUnhandledCardNotFound(error)) {
          return { kind: 'unknownCardType' }
        }
        handleAuthorizationError(error, card)
        throw error
      }
    },
    [authorizationApi, handleAuthorizationError]
  )

  return useMemo(
    () => ({
      ...authorizationApi,
      authorizeDevice,
      authorizeDeviceWithUnknownBCSC,
      authorizeDeviceWithBarcodes,
      authorizeDeviceFromScannedCard,
    }),
    [
      authorizationApi,
      authorizeDevice,
      authorizeDeviceWithUnknownBCSC,
      authorizeDeviceWithBarcodes,
      authorizeDeviceFromScannedCard,
    ]
  )
}
