import { getGlobalAlertMap } from '@/bcsc-theme/api/clientErrorPolicies'
import { useFactoryReset } from '@/bcsc-theme/api/hooks/useFactoryReset'
import { useBCSCStack } from '@/bcsc-theme/contexts/BCSCStackContext'
import { BCSCScreens, BCSCStacks } from '@/bcsc-theme/types/navigators'
import { findMissingSetupError } from '@/bcsc-theme/utils/signing-key-recovery'
import { HelpCentreUrl } from '@/constants'
import { useErrorAlert } from '@/contexts/ErrorAlertContext'
import { AppError } from '@/errors'
import { isAppError } from '@/errors/appError'
import { ensureAppError, getRegistryAppError, isDeviceStorageFullError } from '@/errors/errorHandler'
import { AppEventCode } from '@/events/appEventCode'
import { getBCSCAppStoreUrl } from '@/utils/links'
import { TOKENS, useServices } from '@bifold/core'
import { CommonActions, NavigationProp, useNavigation } from '@react-navigation/native'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Linking, Platform } from 'react-native'

const ANDROID_STORAGE_SETTINGS_INTENT = 'android.settings.INTERNAL_STORAGE_SETTINGS'

// App-wide, not per hook: refused token requests arrive in bursts and share one clock alert. The hold
// also lapses on its own, since Android drops an alert without a button press when another replaces it.
const CLOCK_SKEW_ALERT_HOLD_MS = 30 * 1000
let clockSkewAlertShownAt: number | undefined

// A clock that jumped back (the user fixing it) ends the hold too
const isClockSkewAlertHeld = (now: number) =>
  clockSkewAlertShownAt !== undefined &&
  now >= clockSkewAlertShownAt &&
  now - clockSkewAlertShownAt < CLOCK_SKEW_ALERT_HOLD_MS

export type AppAlerts = ReturnType<typeof useAlerts>
type AlertOnPressAction = () => void | Promise<void>

/**
 * Hook that centralizes alert handling for all {@link AppEventCode} values.
 *
 * This hook acts as the alert policy layer for the application. It maps
 * domain-level {@link AppEventCode} values to their corresponding
 * user-facing alert behavior and executes the appropriate alert when requested.
 *
 * Alerts are categorized as:
 * - Basic alerts: Display a localized title and description with a default close action.
 * - Complex alerts: Include additional actions such as navigation, factory reset,
 *   external linking, or other side effects.
 *
 * @example
 * const alerts = useAlerts(navigation)
 * alerts.unsecuredNetworkAlert() // Shows the unsecured network alert
 *
 * @param navigationProp - Optional React navigation prop used for alert-driven navigation actions.
 * @returns An object containing:
 * - Predefined alert functions for each AppEventCode that can be directly invoked to show the corresponding alert.
 */
export const useAlerts = (navigationProp?: NavigationProp<any>) => {
  const { t } = useTranslation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { emitAlert, emitErrorModal } = useErrorAlert()
  // TODO (MD): Remove this dependency and inject into the alerts that need it (e.g., setupExpiredAlert, factoryResetErrorModal) to avoid unnecessary coupling.
  const factoryReset = useFactoryReset()
  const { stack } = useBCSCStack()

  // Use the provided navigation prop if available. Otherwise, fall back to the default navigation
  // TODO (MD): Remove this dependency and inject into the alerts that need it (e.g., liveCallFileUploadAlert, dataUseWarningAlert) to avoid unnecessary coupling.
  const defaultNavigation = useNavigation<NavigationProp<any>>()
  const navigation = navigationProp ?? defaultNavigation

  const _createBasicErrorModal = useCallback(
    (event: AppEventCode, alertKey: string, params?: Record<string, unknown>) => {
      return (error?: AppError | unknown) => {
        emitErrorModal(
          t(`Alerts.${alertKey}.Title`, params),
          t(`Alerts.${alertKey}.Description`, params),
          ensureAppError(error, event)
        )
      }
    },
    [emitErrorModal, t]
  )

  // _createBasicAlert is a factory function that generates simple alerts for a given AppEventCode and localization key.
  const _createBasicAlert = useCallback(
    (event: AppEventCode, alertKey: string, params?: Record<string, unknown>) => {
      return () => {
        emitAlert(t(`Alerts.${alertKey}.Title`, params), t(`Alerts.${alertKey}.Description`, params), {
          event,
          actions: [
            {
              text: t('Global.OK'),
            },
          ],
        })
      }
    },
    [emitAlert, t]
  )

  // _createProblemWithAccountAlert generates alerts specific to account-related issues that require user action to resolve (e.g., removing the account).
  const _createProblemWithAccountErrorModal = useCallback(
    (event: AppEventCode, errorCode: string) => {
      return (error?: AppError | unknown) => {
        emitErrorModal(
          t(`Alerts.ProblemWithAccount.Title`),
          t(`Alerts.ProblemWithAccount.Description`, { errorCode }),
          ensureAppError(error, event),
          {
            action: {
              text: t('Alerts.ProblemWithAccount.Action1'),
              style: 'destructive',
              onPress: () => {
                // QUESTION (MD): Should we disable the "Remove Account" action to hope the underlying issue is fixed before user needs to remove their account?
                // Trying to prevent unnecessary account verifications whenever possible.
                switch (stack) {
                  case BCSCStacks.Main:
                    return navigation.navigate(BCSCScreens.MainRemoveAccountConfirmation)
                  case BCSCStacks.Onboarding:
                    return navigation.navigate(BCSCScreens.OnboardingRemoveAccountConfirmation)
                  case BCSCStacks.Verify:
                    return navigation.navigate(BCSCScreens.VerifyRemoveAccountConfirmation)
                }

                logger.warn('[ProblemWithAccountAlert] triggered but no matching stack found for navigation', {
                  stack,
                })
              },
            },
          }
        )
      }
    },
    [emitErrorModal, logger, navigation, stack, t]
  )

  const deviceStorageFullAlert = useCallback(
    (error?: unknown) => {
      emitErrorModal(
        t('Alerts.DeviceStorageFull.Title'),
        t('Alerts.DeviceStorageFull.Description'),
        ensureAppError(error, AppEventCode.DEVICE_STORAGE_FULL),
        {
          action: {
            text: t('BCSC.Settings.OpenDeviceSettings'),
            onPress: async () => {
              try {
                if (Platform.OS === 'android') {
                  // On Android we can open the internal storage settings directly
                  await Linking.sendIntent(ANDROID_STORAGE_SETTINGS_INTENT)
                  return
                }
              } catch (error) {
                logger.error('[DeviceStorageFullAlert] Failed to open android settings', error as Error)
              }

              try {
                await Linking.openSettings()
              } catch (error) {
                logger.error('[DeviceStorageFullAlert] Failed to open device settings', error as Error)
              }
            },
          },
        }
      )
    },
    [emitErrorModal, logger, t]
  )

  /**
   * ERR_100 (storage write failure) normally shows the generic "Something went wrong" copy, but
   * when the underlying cause is the device being out of disk space (e.g. the camera failing
   * to save an evidence photo or video), reinstalling/retrying can't succeed — only freeing
   * up space will fix it. Detect that case and show actionable copy instead.
   */
  const failedToWriteToLocalStorageAlert = useCallback(
    (error?: unknown) => {
      if (isDeviceStorageFullError(error)) {
        // Re-wrap as DEVICE_STORAGE_FULL (preserving the original as cause) so analytics and
        // problem reports can distinguish disk-full failures from other storage write errors.
        const appError = isAppError(error, AppEventCode.DEVICE_STORAGE_FULL)
          ? error
          : getRegistryAppError(AppEventCode.DEVICE_STORAGE_FULL, error)

        deviceStorageFullAlert(appError)
        return
      }

      emitErrorModal(
        t('Alerts.SomethingWentWrong.Title'),
        t('Alerts.SomethingWentWrong.Description'),
        ensureAppError(error, AppEventCode.ERR_100_FAILED_TO_WRITE_LOCAL_STORAGE)
      )
    },
    [deviceStorageFullAlert, emitErrorModal, t]
  )

  const unknownErrorModal = useCallback(
    (error?: AppError | unknown) => {
      emitErrorModal(
        t('Error.Problem'),
        t('Error.ProblemDescription'),
        ensureAppError(error, AppEventCode.UNKNOWN_APP_ERROR)
      )
    },
    [emitErrorModal, t]
  )

  // COMPLEX ALERTS - These alerts require additional actions beyond just displaying a message.

  // The device clock is too far off the server's for signed requests; skipped while one is on screen
  const clockSkewAlert = useCallback(() => {
    const now = Date.now()
    if (isClockSkewAlertHeld(now)) {
      return
    }

    clockSkewAlertShownAt = now
    const onClose = () => {
      clockSkewAlertShownAt = undefined
    }

    emitAlert(t('Alerts.ClockSkewError.Title'), t('Alerts.ClockSkewError.Description'), {
      event: AppEventCode.CLOCK_SKEW_ERROR,
      actions: [
        {
          text: t('Global.Close'),
          onPress: onClose,
        },
        {
          text: t('Alerts.ClockSkewError.Action1'),
          onPress: async () => {
            onClose()
            try {
              await Linking.openSettings()
            } catch (error) {
              logger.error('[ClockSkewAlert] Failed to open device settings', error as Error)
            }
          },
        },
      ],
    })
  }, [emitAlert, logger, t])

  const appUpdateRequiredAlert = useCallback(() => {
    emitAlert(t('Alerts.AppUpdateRequired.Title'), t('Alerts.AppUpdateRequired.Description'), {
      event: Platform.OS === 'ios' ? AppEventCode.IOS_APP_UPDATE_REQUIRED : AppEventCode.ANDROID_APP_UPDATE_REQUIRED,
      actions: [
        {
          text: t('Alerts.AppUpdateRequired.Action1'),
          onPress: async () => {
            try {
              const appStoreUrl = getBCSCAppStoreUrl()
              await Linking.openURL(appStoreUrl)
            } catch (error) {
              logger.info('[UpdateRequiredErrorPolicy] Failed to open app store URL', { error })
            }
          },
        },
      ],
    })
  }, [emitAlert, logger, t])

  // Used when the app encounters a fatal error or invalid state where the only recovery option is to reset the app.
  const factoryResetErrorModal = useCallback(
    (error?: AppError | unknown) => {
      emitErrorModal(
        t('Alerts.FactoryReset.Title'),
        t('Alerts.FactoryReset.Description'),
        ensureAppError(error, AppEventCode.FATAL_UNRECOVERABLE_ERROR),
        {
          action: {
            text: t('Alerts.FactoryReset.Action1'),
            style: 'destructive',
            onPress: async () => {
              try {
                const result = await factoryReset()

                if (!result.success) {
                  throw result.error
                }
              } catch (error) {
                logger.error('[FactoryResetAlert] Error factory resetting app', error as Error)
              }
            },
          },
        }
      )
    },
    [emitErrorModal, t, factoryReset, logger]
  )

  // The phone has neither a signing key nor a registration to register one with, as after a move to a new phone.
  // Trying again can't help, so the modal offers to set the app up again.
  const setupMissingErrorModal = useCallback(
    (error: AppError) => {
      emitErrorModal(t('Alerts.SetupMissing.Title'), t('Alerts.SetupMissing.Description'), error, {
        action: {
          text: t('Alerts.SetupMissing.Action1'),
          style: 'destructive',
          onPress: async () => {
            try {
              const result = await factoryReset()

              if (!result.success) {
                throw result.error
              }
            } catch (resetError) {
              logger.error('[SetupMissingAlert] Error factory resetting app', resetError as Error)
              // This modal closed before the reset ran: show the failure, with the reset to try again
              factoryResetErrorModal(resetError)
            }
          },
        },
      })
    },
    [emitErrorModal, t, factoryReset, factoryResetErrorModal, logger]
  )

  const videoPromptsMissingAlert = useCallback(
    (error?: unknown) => {
      const setupMissing = findMissingSetupError(error)

      if (setupMissing) {
        return setupMissingErrorModal(setupMissing)
      }

      _createBasicErrorModal(AppEventCode.VIDEO_PROMPTS_MISSING, 'VideoPromptsMissing')(error)
    },
    [_createBasicErrorModal, setupMissingErrorModal]
  )

  const setupExpiredAlert = useCallback(() => {
    emitAlert(t('Alerts.SetupExpired.Title'), t('Alerts.SetupExpired.Description'), {
      event: AppEventCode.USER_INPUT_EXPIRED_VERIFY_REQUEST,
      actions: [
        {
          text: t('Global.OK'),
          onPress: async () => {
            try {
              await factoryReset()
            } catch (error) {
              logger.error('[ExpiredAppSetupErrorPolicy] Failed resetting application', error as Error)
            }
          },
        },
      ],
    })
  }, [emitAlert, logger, t, factoryReset])

  const liveCallFileUploadAlert = useCallback(() => {
    emitAlert(t('Alerts.LiveCallFileUploadError.Title'), t('Alerts.LiveCallFileUploadError.Description'), {
      event: AppEventCode.LIVE_CALL_FILE_UPLOAD_ERROR,
      /**
       * Note: Documentation states 'OK' just closes the alert, but also states:
       * "On 'Call Now' if the photos could not be uploaded the video call will not be created."
       *  So we navigate back to the verification method selection screen to restart the flow.
       */
      actions: [
        {
          text: t('Global.OK'),
          onPress: () => {
            navigation.dispatch(
              CommonActions.reset({
                index: 0,
                routes: [{ name: BCSCScreens.VerificationMethodSelection }],
              })
            )
          },
        },
      ],
    })
  }, [emitAlert, navigation, t])

  const dataUseWarningAlert = useCallback(() => {
    emitAlert(t('Alerts.DataUseWarning.Title'), t('Alerts.DataUseWarning.Description'), {
      event: AppEventCode.DATA_USE_WARNING,
      actions: [
        {
          text: t('Global.Continue'),
          style: 'cancel',
        },
        {
          text: t('Alerts.DataUseWarning.Action1'),
          onPress: () => {
            navigation.navigate(BCSCScreens.TakePhoto, {
              forLiveCall: true,
              deviceSide: 'front',
              cameraInstructions: '',
              cameraLabel: '',
            })
          },
          style: 'destructive',
        },
      ],
    })
  }, [emitAlert, navigation, t])

  // INTERACTION DRIVEN ALERTS - These alerts require an additional context-specific action to be passed in when triggered.

  const liveCallHavingTroubleAlert = useCallback(
    (onAction: AlertOnPressAction) => {
      emitAlert(t('Alerts.LiveCallHavingTrouble.Title'), t('Alerts.LiveCallHavingTrouble.Description'), {
        event: AppEventCode.IN_CALL_HAVING_TROUBLE,
        actions: [
          {
            text: t('Global.Close'),
          },
          {
            text: t('Alerts.LiveCallHavingTrouble.Action1'),
            style: 'destructive',
            onPress: onAction,
          },
        ],
      })
    },
    [emitAlert, t]
  )

  const cancelVerificationRequestAlert = useCallback(
    (onAction: AlertOnPressAction) => {
      emitAlert(t('Alerts.CancelVerificationRequest.Title'), t('Alerts.CancelVerificationRequest.Description'), {
        event: AppEventCode.CANCEL_VERIFICATION_REQUEST,
        actions: [
          {
            text: t('Alerts.CancelVerificationRequest.Action1'),
            style: 'destructive',
            onPress: onAction,
          },
          {
            text: t('Global.Cancel'),
            style: 'cancel',
          },
        ],
      })
    },
    [emitAlert, t]
  )

  const loginRequestExpiredAlert = useCallback(
    (onAction: AlertOnPressAction) => {
      emitAlert(t('Alerts.LoginRequestExpired.Title'), t('Alerts.LoginRequestExpired.Description'), {
        event: AppEventCode.NOT_FOUND,
        actions: [
          {
            text: t('Global.OK'),
            onPress: onAction,
          },
        ],
      })
    },
    [emitAlert, t]
  )

  const pairingCodeScannedDuringTransferAlert = useCallback(
    (onTryAgain: AlertOnPressAction, onVerifyInstead: AlertOnPressAction) => {
      emitAlert(
        t('Alerts.PairingCodeScannedDuringTransfer.Title'),
        t('Alerts.PairingCodeScannedDuringTransfer.Description'),
        {
          event: AppEventCode.PAIRING_CODE_SCANNED_DURING_TRANSFER,
          actions: [
            {
              text: t('Alerts.PairingCodeScannedDuringTransfer.Action1'),
              style: 'default',
              onPress: onTryAgain,
            },
            {
              text: t('Alerts.PairingCodeScannedDuringTransfer.Action2'),
              style: 'cancel',
              onPress: onVerifyInstead,
            },
          ],
        }
      )
    },
    [emitAlert, t]
  )

  const accountTransferUnavailableAlert = useCallback(
    (error?: AppError | unknown) => {
      emitErrorModal(
        t('Alerts.AccountTransferUnavailable.Title'),
        t('Alerts.AccountTransferUnavailable.Description'),
        ensureAppError(error, AppEventCode.ACCOUNT_TRANSFER_UNAVAILABLE),
        {
          enableReport: false,
          enableDetails: false,
          action: { text: t('Global.Okay'), onPress: () => {} },
          descriptionLink: {
            text: t('Alerts.AccountTransferUnavailable.ContactUsLink'),
            onPress: () =>
              navigation.navigate(BCSCScreens.MainWebView, {
                url: HelpCentreUrl.CONTACT_US,
                title: t('BCSC.Screens.ContactUs'),
              }),
          },
        }
      )
    },
    [emitErrorModal, navigation, t]
  )

  return useMemo(
    () =>
      // prettier-ignore
      ({
      clockSkewAlert,
      appUpdateRequiredAlert,
      setupExpiredAlert,
      liveCallFileUploadAlert,
      dataUseWarningAlert,
      liveCallHavingTroubleAlert,
      cancelVerificationRequestAlert,
      loginRequestExpiredAlert,
      forgetPairingsAlert: _createBasicAlert(AppEventCode.FORGET_ALL_PAIRINGS, 'ForgetPairings'), // Informative success alert
      pairingCodeScannedDuringTransferAlert,
      accountTransferUnavailableAlert,

      unknownErrorModal,
      factoryResetAlert: factoryResetErrorModal,
      problemWithAppAlert: _createBasicErrorModal(AppEventCode.GENERAL, 'SomethingWentWrong'),
      accountNotFoundAlert: _createBasicErrorModal(AppEventCode.ACCOUNT_NOT_FOUND, 'SomethingWentWrong'),
      deviceAuthenticationErrorAlert: _createBasicErrorModal(AppEventCode.DEVICE_AUTHENTICATION_ERROR, 'DeviceAuthenticationError'),
      unsecuredNetworkAlert: _createBasicErrorModal(AppEventCode.UNSECURED_NETWORK, 'UnsecuredNetwork'),
      serverTimeoutAlert: _createBasicErrorModal(AppEventCode.SERVER_TIMEOUT, 'ServerTimeout'),
      serverErrorAlert: _createBasicErrorModal(AppEventCode.SERVER_ERROR, 'ServerError'),
      tooManyAttemptsAlert: _createBasicErrorModal(AppEventCode.TOO_MANY_ATTEMPTS, 'TooManyAttempts'),
      verificationNotCompleteAlert: _createBasicErrorModal(AppEventCode.VERIFY_NOT_COMPLETE, 'VerificationNotComplete'),
      invalidPairingCodeAlert: _createBasicErrorModal(AppEventCode.INVALID_PAIRING_CODE, 'InvalidPairingCode'),
      alreadyVerifiedAlert: _createBasicErrorModal(AppEventCode.ALREADY_VERIFIED, 'AlreadyVerified'),
      fileUploadErrorAlert: _createBasicErrorModal(AppEventCode.FILE_UPLOAD_ERROR, 'FileUploadError'),
      videoPromptsMissingAlert, // Offers to set up again when the phone has lost its setup
      documentExpiredAlert: _createBasicAlert(AppEventCode.ERR_209_BAD_REQUEST, 'DocumentExpired'),
      bcscCardAlreadyAddedAlert: _createBasicAlert(AppEventCode.EVIDENCE_BCSC_CARD_ALREADY_ADDED, 'BcscCardAlreadyAdded'),
      loginSameDeviceInvalidPairingCodeAlert: _createBasicErrorModal(AppEventCode.LOGIN_SAME_DEVICE_INVALID_PAIRING_CODE, 'InvalidPairingCodeSameDevice'),
      failedToWriteToLocalStorageAlert,
      failedToReadFromLocalStorageAlert: _createBasicErrorModal(AppEventCode.ERR_101_FAILED_TO_READ_LOCAL_STORAGE, 'SomethingWentWrong'),
      clientRegistrationNullAlert: _createBasicErrorModal(AppEventCode.ERR_102_CLIENT_REGISTRATION_UNEXPECTEDLY_NULL, 'SomethingWentWrong'),
      unableToDecryptIdTokenAlert: _createBasicErrorModal(AppEventCode.ERR_105_UNABLE_TO_DECRYPT_AND_VERIFY_ID_TOKEN, 'SomethingWentWrong'),
      failedToDeserializeJsonAlert: _createBasicErrorModal(AppEventCode.ERR_109_FAILED_TO_DESERIALIZE_JSON, 'SomethingWentWrong'),
      unableToDecryptJweAlert: _createBasicErrorModal(AppEventCode.ERR_110_UNABLE_TO_DECRYPT_JWE, 'SomethingWentWrong'),
      toJsonMethodFailureAlert: _createBasicErrorModal(AppEventCode.ERR_120_TOJSON_METHOD_FAILURE, 'SomethingWentWrong'),
      toJsonStringMethodFailureAlert: _createBasicErrorModal(AppEventCode.ERR_120_TOJSONSTRING_METHOD_FAILURE, 'SomethingWentWrong'),
      keychainKeyExistsAlert: _createBasicErrorModal(AppEventCode.ERR_120_KEYCHAIN_KEY_EXISTS_ERROR, 'SomethingWentWrong'),
      keychainKeyDoesntExistAlert: _createBasicErrorModal(AppEventCode.ERR_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR, 'SomethingWentWrong'),
      keychainKeyGenerationAlert: _createBasicErrorModal(AppEventCode.ERR_120_KEYCHAIN_KEY_GENERATION_ERROR, 'SomethingWentWrong'),
      keychainUnavailableAlert: _createBasicErrorModal(AppEventCode.ERR_120_KEYCHAIN_UNAVAILABLE_ERROR, 'KeychainUnavailable'),
      jwtDeviceInfoAlert: _createBasicErrorModal(AppEventCode.ERR_120_JWT_DEVICE_INFO_ERROR, 'SomethingWentWrong'),
      clientRegistrationFailureAlert: _createBasicErrorModal(AppEventCode.ERR_120_CLIENT_REGISTRATION_FAILURE, 'SomethingWentWrong'),
      missingJwkAlert: _createBasicErrorModal(AppEventCode.ERR_111_UNABLE_TO_VERIFY_MISSING_JWK, 'SomethingWentWrong'),
      jwsVerificationFailedAlert: _createBasicErrorModal(AppEventCode.ERR_112_JWS_VERIFICATION_FAILED, 'SomethingWentWrong'),
      joseExceptionAlert: _createBasicErrorModal(AppEventCode.ERR_113_UNABLE_TO_VERIFY_JOSE_EXCEPTION, 'SomethingWentWrong'),
      failedToGetClaimsSetAlert: _createBasicErrorModal(AppEventCode.ERR_114_FAILED_TO_GET_CLAIMS_SET_AFTER_DECRYPT_AND_VERIFY, 'SomethingWentWrong'),
      failedToSerializeJsonAlert: _createBasicErrorModal(AppEventCode.ERR_115_FAILED_TO_SERIALIZE_JSON, 'SomethingWentWrong'),
      failedToParseJwsAlert: _createBasicErrorModal(AppEventCode.ERR_117_FAILED_TO_PARSE_JWS, 'SomethingWentWrong'),
      tokenUnexpectedlyNullAlert: _createBasicErrorModal(AppEventCode.ERR_119_TOKEN_UNEXPECTEDLY_NULL, 'SomethingWentWrong'),
      loginServerErrorAlert: _createBasicErrorModal(AppEventCode.LOGIN_SERVER_ERROR, 'ProblemWithLogin', { errorCode: '303' }),
      loginDeviceErrorAlert: _createBasicErrorModal(AppEventCode.LOGIN_DEVICE_ERROR, 'ProblemWithLogin', { errorCode: '303' }),
      problemWithLoginAlert: _createBasicErrorModal(AppEventCode.LOGIN_PARSE_URI, 'ProblemWithLogin', { errorCode: '304' }),
      personCredentialSuspendedAlert: _createProblemWithAccountErrorModal(AppEventCode.AUTO_CRED_ACCOUNT_SUSPENDED, '3205'),
      personCredentialDeactivatedAlert: _createProblemWithAccountErrorModal(AppEventCode.AUTO_CRED_ACCOUNT_DEACTIVATED, '3206'),
      loginRejected401Alert: _createProblemWithAccountErrorModal(AppEventCode.LOGIN_REJECTED_401, '401'),
      loginRejected403Alert: _createProblemWithAccountErrorModal(AppEventCode.LOGIN_REJECTED_403, '403'),
      loginRejected400Alert: _createProblemWithAccountErrorModal(AppEventCode.LOGIN_REJECTED_400, '400-1'),
      noTokensReturnedAlert: _createProblemWithAccountErrorModal(AppEventCode.NO_TOKENS_RETURNED, '214'),
      invalidTokenAlert: _createProblemWithAccountErrorModal(AppEventCode.INVALID_TOKEN, '215'),
      invalidClientMetadataAlert: _createBasicErrorModal(AppEventCode.INVALID_CLIENT_METADATA, 'SomethingWentWrong'),
      serverConfigurationAlert: _createBasicErrorModal(AppEventCode.ADD_CARD_SERVER_CONFIGURATION, 'ProblemWithService', { errorCode: '201' }),
      dynamicRegistrationErrorAlert: _createBasicErrorModal(AppEventCode.ADD_CARD_DYNAMIC_REGISTRATION, 'DynamicRegistrationError', { errorCode: '202' }),
      // Unsupported-OS rejection (issue #4091): basic alert (OK only, no "Report a Problem"),
      // matching V3. Reuses the DynamicRegistrationError "(error 202)" copy. Shared by the
      // registration (2824) and pairing-login (2208) unsupported-OS paths — see clientErrorPolicies.ts.
      unsupportedOsAlert: _createBasicAlert(AppEventCode.ADD_CARD_DYNAMIC_REGISTRATION, 'DynamicRegistrationError', { errorCode: '202' }),
      termsOfUseErrorAlert: _createBasicErrorModal(AppEventCode.ADD_CARD_TERMS_OF_USE, 'ProblemWithService', { errorCode: '203' }),
      incorrectOsAlert: _createBasicErrorModal(AppEventCode.ADD_CARD_INCORRECT_OS, 'DynamicRegistrationError', { errorCode: '204' }),
      addCardNotAvailableAlert: _createBasicErrorModal(AppEventCode.ADD_CARD_PROVIDER, 'AddCardNotAvailable'),
      missingJsonValuesAlert: _createBasicErrorModal(AppEventCode.ERR_206_MISSING_OR_NULL_VALUES_IN_JSON_RESPONSE, 'SomethingWentWrong'),
      signClaimsErrorAlert: _createBasicErrorModal(AppEventCode.ERR_207_UNABLE_TO_SIGN_CLAIMS_SET, 'SomethingWentWrong'),
      unexpectedNetworkCallAlert: _createBasicErrorModal(AppEventCode.ERR_208_UNEXPECTED_NETWORK_CALL_EXCEPTION, 'SomethingWentWrong'),
      badRequestAlert: _createBasicErrorModal(AppEventCode.ERR_209_BAD_REQUEST, 'BadRequest'),
      unauthorizedAlert: _createBasicErrorModal(AppEventCode.ERR_210_UNAUTHORIZED, 'SomethingWentWrong'),
      // 403/404 are server/permission/resource issues, not a broken install — use the neutral
      // "Problem with Service / please try again later" copy rather than "reinstall the app".
      forbiddenAlert: _createBasicErrorModal(AppEventCode.FORBIDDEN, 'ProblemWithService', { errorCode: '403' }),
      notFoundAlert: _createBasicErrorModal(AppEventCode.NOT_FOUND, 'ProblemWithService', { errorCode: '404' }),
      serverOutageAlert: _createBasicErrorModal(AppEventCode.ERR_211_SERVER_OUTAGE, 'SomethingWentWrong'),
      retryLaterAlert: _createBasicErrorModal(AppEventCode.ERR_212_RETRY_LATER, 'SomethingWentWrong'),
      creatingClientRegistrationFailedAlert: _createBasicErrorModal(AppEventCode.ERR_213_FAILED_CREATING_CLIENT_REGISTRATION, 'SomethingWentWrong'),
      keysOutOfSyncAlert: _createBasicErrorModal(AppEventCode.ERR_299_KEYS_OUT_OF_SYNC, 'SomethingWentWrong'),
      emptyResponseAlert: _createBasicErrorModal(AppEventCode.ERR_300_EMPTY_RESPONSE, 'SomethingWentWrong'),
      failedToRetrieveStringResourceAlert: _createBasicErrorModal(AppEventCode.ERR_400_FAILED_TO_RETRIEVE_STRING_RESOURCE, 'SomethingWentWrong'),
      invalidUrlAlert: _createBasicErrorModal(AppEventCode.ERR_500_INVALID_URL, 'SomethingWentWrong'),
      failedToRotateWalletKeyAlert: _createBasicErrorModal(AppEventCode.WALLET_KEY_ROTATION_ERROR, 'SomethingWentWrong'),
      failedToSwitchMediatorAlert: _createBasicErrorModal(AppEventCode.MEDIATOR_SWITCH_ERROR, 'SomethingWentWrong'),
      invalidRegistrationRequestAlert: _createBasicErrorModal(AppEventCode.ERR_501_INVALID_REGISTRATION_REQUEST, 'SomethingWentWrong'),
      registrationKeyNotConfirmedAlert: _createBasicErrorModal(AppEventCode.ERR_121_REGISTRATION_KEY_NOT_CONFIRMED, 'SomethingWentWrong'),
      deviceStorageFullAlert,
    }),
    [
      clockSkewAlert,
      appUpdateRequiredAlert,
      setupExpiredAlert,
      liveCallFileUploadAlert,
      dataUseWarningAlert,
      liveCallHavingTroubleAlert,
      cancelVerificationRequestAlert,
      loginRequestExpiredAlert,
      pairingCodeScannedDuringTransferAlert,
      accountTransferUnavailableAlert,
      _createBasicAlert,
      unknownErrorModal,
      factoryResetErrorModal,
      videoPromptsMissingAlert,
      _createBasicErrorModal,
      failedToWriteToLocalStorageAlert,
      _createProblemWithAccountErrorModal,
      deviceStorageFullAlert,
    ]
  )
}

/**
 * Shows an error alert based on the provided error.
 * Falls back to a generic unknown error modal if not recognized.
 * @param error - The error to handle.
 * @param alerts - The AppAlerts object containing alert functions.
 */
export function showErrorAlert(error: unknown, alerts: AppAlerts) {
  const alert = isAppError(error) && getGlobalAlertMap(alerts).get(error.appEvent)

  if (alert) {
    alert(error)
    return
  }

  // If no specific alert is found for the error, show a generic unknown error modal.
  alerts.unknownErrorModal(error)
}
