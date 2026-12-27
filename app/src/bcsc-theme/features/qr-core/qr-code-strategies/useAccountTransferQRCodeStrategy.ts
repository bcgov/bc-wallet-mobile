import useApi from '@/bcsc-theme/api/hooks/useApi'
import { ScanDeviceCodeRef } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useBCSCApiClient } from '@/bcsc-theme/hooks/useBCSCApiClient'
import { useDeviceAuthorizationRecovery } from '@/bcsc-theme/hooks/useDeviceAuthorizationRecovery'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { readAccount } from '@/bcsc-theme/services/account'
import { useRateLimit } from '@/bcsc-theme/services/hooks/useRateLimit'
import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { selectVerificationState } from '@/bcsc-theme/state/verification/selectors'
import { BCSC_EMAIL_NOT_PROVIDED } from '@/constants'
import { AppError, isAxiosAppError, isHandledAppError } from '@/errors/appError'
import { ensureAppError } from '@/errors/errorHandler'
import { AppEventCode } from '@/events/appEventCode'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useRoute } from '@react-navigation/native'
import { useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { createDeviceSignedJWT, isAccountRegistered } from 'react-native-bcsc-core'
import uuid from 'react-native-uuid'
import { QRCodeStrategy, QRError } from '../useQRScanner'

const TRANSFER_QR_PATH = /selfsetup\.html$/i

// A transfer code is a credential, so this stays in memory and is never logged
const rejectedTransferCodes = new Set<string>()

export const clearRejectedTransferCodes = () => rejectedTransferCodes.clear()

enum TransferOutcome {
  Transferred = 'transferred',
  CodeRejected = 'code_rejected',
  RateLimited = 'rate_limited',
}

export const useAccountTransferQRCodeStrategy = (
  /**
   * Callback function to be called when the account transfer is successful.
   * ie: Navigate to the "Verification Success" screen.
   */
  onSuccess: () => void,
  /**
   * Callback function to be called when the account is already verified.
   * ie: Navigate to the "Already Verified" screen
   */
  onAlreadyVerified: (() => void) | undefined,
  /**
   * Called instead of failing when the server is making this device wait before another transfer attempt.
   */
  onRateLimited: () => void,
  /**
   * `onRejected` is called instead of failing when the server rejects the transfer code, or has rejected it before.
   * `scanDeviceCodeRef` is given the device code a scan creates, so that "Verify instead" can undo it.
   */
  { onRejected, scanDeviceCodeRef }: { onRejected: () => void; scanDeviceCodeRef: ScanDeviceCodeRef }
): QRCodeStrategy => {
  const { t } = useTranslation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { deviceAttestation, authorization, token } = useApi()
  const apiClient = useBCSCApiClient()
  const { updateTokens } = useSecureActions()
  const { deviceCode: savedDeviceCode, deviceCodeExpiresAt: savedExpiresAt, updateDeviceCodes } = useDeviceCodes()
  const { updateEmail } = useAccountFlags()
  const [store] = useStore<BCState>()
  const { isVerified } = selectVerificationState(store)
  const { recordRateLimit, getWait } = useRateLimit()
  // Shared by several scanner screens, so the origin screen for recovery is whichever one renders this hook
  const route = useRoute()
  const attemptWithRecovery = useDeviceAuthorizationRecovery()
  const deviceCodeRef = useRef<string | undefined>(savedDeviceCode)
  const deviceCodeExpiresAtRef = useRef<Date | undefined>(savedExpiresAt)
  const registeredDuringScan = useRef(false)
  const step = useRef('initAccountTransfer') // Tracks the current step of the account transfer process for error reporting
  const updateStep = (newStep: string) => (step.current = newStep)

  const registerDevice = useCallback(async () => {
    if (savedDeviceCode) {
      deviceCodeRef.current = savedDeviceCode
      deviceCodeExpiresAtRef.current = savedExpiresAt
      return
    }

    updateStep('deviceAuthorization')
    const deviceAuth = await attemptWithRecovery(() => authorization.authorizeDevice(), route.name)
    registeredDuringScan.current = true
    // Set before the saves, either of which can fail
    scanDeviceCodeRef.current = deviceAuth.device_code

    const expiresAt = new Date(Date.now() + deviceAuth.expires_in * 1000)

    updateStep('updateEmail')
    await updateEmail({
      emailAddress: deviceAuth.verified_email || BCSC_EMAIL_NOT_PROVIDED,
      isEmailVerified: !!deviceAuth.verified_email,
    })

    updateStep('updateDeviceCodes')
    await updateDeviceCodes({
      deviceCode: deviceAuth.device_code,
      userCode: deviceAuth.user_code,
      deviceCodeExpiresAt: expiresAt,
    })

    deviceCodeRef.current = deviceAuth.device_code
    deviceCodeExpiresAtRef.current = expiresAt
  }, [
    savedDeviceCode,
    savedExpiresAt,
    attemptWithRecovery,
    authorization,
    route.name,
    updateDeviceCodes,
    updateEmail,
    scanDeviceCodeRef,
  ])

  // Fields are picked one by one: a whole error can carry a server response
  const rememberRejectedCode = useCallback(
    (transferToken: string, error: AppError) => {
      rejectedTransferCodes.add(transferToken)

      const expiresAt = deviceCodeExpiresAtRef.current
      logger.warn('[useAccountTransferQRCodeStrategy] Transfer code rejected by the server', {
        code: error.code,
        status: 400,
        accountTransferFailedDuring: step.current,
        accountTransferRegisteredAccountDuringScan: registeredDuringScan.current,
        accountTransferScanner: route.name,
        accountTransferDeviceCodeExpired: expiresAt && expiresAt.getTime() <= Date.now(),
      })
    },
    [logger, route.name]
  )

  const transferAccount = useCallback(
    async (transferToken: string): Promise<TransferOutcome> => {
      updateStep('getAccount')
      const account = await readAccount()

      if (!account) {
        throw new QRError('Local account not found')
      }

      // The transfer is requested as this device's client, so the account needs its registration
      if (!isAccountRegistered(account)) {
        throw new QRError('Local account is not registered')
      }

      // ias tokens expect times in seconds since epoch
      const timeInSeconds = Math.floor(Date.now() / 1000)

      updateStep('createDeviceSignedJWT')
      const newDeviceJWT = await createDeviceSignedJWT({
        aud: account.issuer,
        iss: account.clientID,
        sub: account.clientID,
        iat: timeInSeconds,
        exp: timeInSeconds + 60, // give this token 1 minute to live
        jti: uuid.v4().toString(),
      })

      updateStep('getDeviceCode')
      const deviceCode = deviceCodeRef.current
      if (!deviceCode) {
        throw new QRError('Device code not found')
      }

      // Checked again for a wait that reached this scanner while it prepared the request
      if (getWait(RateLimitedAction.QRTransfer).type === RateLimitWaitType.Waiting) {
        updateStep('rateLimited')
        return TransferOutcome.RateLimited
      }

      updateStep('verifyAttestation')
      let response
      try {
        response = await deviceAttestation.verifyAttestation({
          client_id: account.clientID,
          device_code: deviceCode,
          attestation: transferToken,
          client_assertion: newDeviceJWT,
        })
      } catch (error) {
        // Caught around this request only: a 400 or 429 from the token request says nothing about the code
        if (recordRateLimit(RateLimitedAction.QRTransfer, error)) {
          return TransferOutcome.RateLimited
        }
        if (!isAxiosAppError(error, 400)) {
          throw error
        }
        rememberRejectedCode(transferToken, error)
        return TransferOutcome.CodeRejected
      }

      if (!response) {
        throw new QRError('Attestation was not accepted')
      }

      updateStep('getDeviceToken')
      const deviceToken = await token.deviceToken({
        client_id: account.clientID,
        device_code: deviceCode,
        client_assertion: newDeviceJWT,
      })

      apiClient.tokens = deviceToken

      updateStep('updateTokens')
      await updateTokens({ refreshToken: deviceToken.refresh_token, accessToken: deviceToken.access_token })
      return TransferOutcome.Transferred
    },
    [deviceAttestation, token, apiClient, updateTokens, rememberRejectedCode, getWait, recordRateLimit]
  )

  const matches = useCallback((uri: string): boolean => {
    return extractTransferToken(uri) !== null
  }, [])

  const handle = useCallback(
    async (uri: string): Promise<void> => {
      registeredDuringScan.current = false
      updateStep('startAccountTransfer')

      const transferToken = extractTransferToken(uri)
      if (!transferToken) {
        logger.warn('[useAccountTransferQRCodeStrategy] matched but failed to extract transferToken')
        throw new QRError('Unable to extract transfer token from uri')
      }

      if (isVerified && onAlreadyVerified) {
        updateStep('alreadyVerified')
        onAlreadyVerified()
        return
      }

      // Every attempt during the wait counts against the server's limit and pushes the wait out
      if (getWait(RateLimitedAction.QRTransfer).type === RateLimitWaitType.Waiting) {
        updateStep('rateLimited')
        onRateLimited()
        return
      }

      if (rejectedTransferCodes.has(transferToken)) {
        logger.info('[useAccountTransferQRCodeStrategy] Transfer code already rejected, not sent', {
          scanner: route.name,
        })
        onRejected()
        return
      }

      updateStep('registerDevice')
      await registerDevice()

      updateStep('transferAccount')
      const outcome = await transferAccount(transferToken)

      if (outcome === TransferOutcome.RateLimited) {
        onRateLimited()
        return
      }

      if (outcome === TransferOutcome.CodeRejected) {
        onRejected()
        return
      }

      updateStep('accountTransferSuccess')
      onSuccess()
    },
    [
      logger,
      onAlreadyVerified,
      onRateLimited,
      onRejected,
      onSuccess,
      route.name,
      registerDevice,
      isVerified,
      transferAccount,
      getWait,
    ]
  )

  const toErrorModal = useCallback(
    (error: unknown) => {
      const appError = ensureAppError(error, AppEventCode.ACCOUNT_TRANSFER_ERROR)

      appError.addContext({
        accountTransferFailedDuring: step.current,
        accountTransferRegisteredAccountDuringScan: registeredDuringScan.current,
      })

      logger.error('[useAccountTransferQRCodeStrategy] Error during account transfer', appError)

      if (isHandledAppError(error)) {
        logger.debug('[useAccountTransferQRCodeStrategy] Account transfer error previously handled')
        return null
      }

      return {
        error: appError,
        title: t('BCSC.Scan.AccountTransferErrorTitle'),
        description: t('BCSC.Scan.AccountTransferErrorDescription'),
      }
    },
    [logger, t]
  )

  return useMemo(() => ({ matches, handle, toErrorModal }), [matches, handle, toErrorModal])
}

export const extractTransferToken = (uri: string): string | null => {
  try {
    const url = new URL(uri)
    if (!TRANSFER_QR_PATH.test(url.pathname)) {
      return null
    }
    const transferToken = url.search.startsWith('?') ? url.search.slice(1) : url.search
    return transferToken || null
  } catch {
    return null
  }
}
