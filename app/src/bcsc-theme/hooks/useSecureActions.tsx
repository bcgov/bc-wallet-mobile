import { isRefreshTokenExpired } from '@/bcsc-theme/state/account/refresh-token'
import { isAppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import {
  cancelVerificationReminders,
  scheduleVerificationReminders,
} from '@/services/notifications/verificationReminders'
import { BCDispatchAction, BCSCSecureState, BCState, NonBCSCUserMetadata, ResidentialAddressDraft } from '@/store'
import { throwNativeBcscError } from '@bcsc-theme/utils/native-error-map'
import { DispatchAction, TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'
import {
  AccountFlags,
  BarcodePayload,
  BCSCCardProcess,
  CredentialInfo,
  deleteAccountFlags,
  deleteAuthorizationRequest,
  deleteCredential,
  deleteEvidence,
  deleteSavedServices,
  deleteToken,
  EvidenceMetadata,
  EvidenceType,
  getAccount,
  getAccountFlags,
  getAuthorizationRequest,
  getCredential,
  getEvidence,
  getSavedServices,
  getToken,
  isAccountRegistered,
  NativeAuthorizationRequest,
  NativeSavedService,
  PhotoMetadata,
  setAccountFlags,
  setAuthorizationRequest,
  setCredential,
  setEvidence,
  setSavedServices,
  setToken,
  TokenType,
} from 'react-native-bcsc-core'
import { DeviceVerificationOption } from '../api/hooks/useAuthorizationApi'
import { TokenResponse } from '../api/hooks/useTokens'
import {
  clearDeviceRegistration,
  DeviceRegistration,
  fillInDeviceRegistration,
  readStoredDeviceRegistration,
  saveDeviceRegistration,
} from '../services/device-registration'
import { ProvinceCode } from '../utils/address-utils'
import { createVerifiedCredential, isCredentialDeactivated } from '../utils/bcsc-credential'
import { isCardEvidenceComplete, isEvidenceAwaitingDocumentNumber } from '../utils/card-utils'
import { KeyRecoveryStatus, performKeyRecovery, reRegisterNewestKey } from '../utils/key-recovery'
import {
  confirmRegistrationClientId,
  getRegistrationTokenClientId,
  isUnusableClientIdError,
} from '../utils/registration-token'
import { stripDisallowedNameCharacters } from '../utils/validation'
import { useBCSCApiClientState } from './useBCSCApiClient'

/**
 * Hook to manage secure state and actions for sensitive data.
 *
 * This hook provides methods to:
 * - Update secure state values and persist them to native storage
 * - Hydrate secure state from native storage after authentication
 * - Clear secure state (eg. on logout/lock)
 * - Remove everything from native storage (eg. on account removal)
 *
 * Usage:
 * ```tsx
 * const {
 *   updateTokens,
 *   updateUserInfo,
 *   hydrateSecureState,
 *   clearSecureState,
 *   deleteSecureData
 * } = useSecureActions()
 *
 * // Save tokens received from API
 * await updateTokens({ refreshToken: 'abc123' })
 *
 * // Save the registration the server returned
 * await saveRegistration({ clientId, issuer, registrationAccessToken })
 *
 * // After successful authentication:
 * await hydrateSecureState()
 *
 * // On logout:
 * clearSecureState()
 *
 * // On account removal:
 * await deleteSecureData()
 * ```
 */
export const useSecureActions = () => {
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { t } = useTranslation()
  const { client: apiClient, isClientReady } = useBCSCApiClientState()

  // ============================================================================
  // PERSISTENCE LAYER - Direct native storage operations, not for external use
  // ============================================================================

  /**
   * Persists tokens to native secure storage. The registration access token is not one of them: it is
   * saved with its client ID (see saveRegistration).
   *
   * @param refreshToken OAuth refresh token
   * @param accessToken OAuth access token (not used much from storage in v3, for
   * most use cases access token doesn't live long enough to need persistence)
   */
  const persistTokens = useCallback(
    async (refreshToken?: string, accessToken?: string) => {
      try {
        const promises: Promise<boolean | TokenResponse>[] = []

        if (refreshToken) {
          logger.info(`Persisting refresh token`)
          promises.push(setToken(TokenType.Refresh, refreshToken))
        }

        if (accessToken) {
          logger.info(`Persisting access token`)
          promises.push(setToken(TokenType.Access, accessToken))
        }

        await Promise.all(promises)
        logger.info(`Tokens persisted to native storage successfully`)
      } catch (error) {
        logger.error('Failed to persist tokens:', error as Error)
        throwNativeBcscError(error)
      }
    },
    [logger]
  )

  /**
   * Persists authorization request data to native secure storage.
   * This includes PII like birthdate, serial, email, and device codes.
   * Merges with existing data to avoid overwriting previously saved fields.
   */
  const persistAuthorizationRequest = useCallback(
    async (data: Partial<NativeAuthorizationRequest>) => {
      try {
        const existingData = await getAuthorizationRequest()
        const mergedData = { ...existingData, ...data }
        await setAuthorizationRequest(mergedData as NativeAuthorizationRequest)
        logger.info('Authorization request persisted to native storage')
      } catch (error) {
        logger.error('Failed to persist authorization request:', error as Error)
        throwNativeBcscError(error)
      }
    },
    [logger]
  )

  /**
   * Persists account flags to native secure storage.
   * This includes user preferences and verification flags.
   * Merges with existing data to avoid overwriting previously saved fields.
   */
  const persistAccountFlags = useCallback(
    async (flags: AccountFlags) => {
      try {
        const existingFlags = await getAccountFlags()
        const mergedFlags = { ...existingFlags, ...flags }
        await setAccountFlags(mergedFlags)
        logger.info('Account flags persisted to native storage')
      } catch (error) {
        logger.error('Failed to persist account flags:', error as Error)
        throwNativeBcscError(error)
      }
    },
    [logger]
  )

  /**
   * Persists evidence metadata to native secure storage.
   * This includes document numbers, photo metadata, and evidence types.
   */
  const persistEvidenceData = useCallback(
    async (evidenceData: EvidenceMetadata[]) => {
      try {
        await setEvidence(evidenceData)
        logger.info('Evidence persisted to native storage')
      } catch (error) {
        logger.error('Failed to persist evidence metadata:', error as Error)
        throwNativeBcscError(error)
      }
    },
    [logger]
  )

  /**
   * Removes the copy of the client ID that an authorization request carried over from v3 can hold (Android
   * only: an iOS request has none). The rest of the request, such as a verification in progress, is kept.
   */
  const removeCarriedOverClientId = useCallback(async () => {
    try {
      const existingData = await getAuthorizationRequest()
      if (!existingData?.clientID) {
        return
      }

      const remainingData = { ...existingData }
      delete remainingData.clientID
      await setAuthorizationRequest(remainingData)
      logger.info('Client ID carried over from v3 removed from the authorization request')
    } catch (error) {
      logger.error('Failed to remove the client ID carried over from v3:', error as Error)
      throwNativeBcscError(error)
    }
  }, [logger])

  // ============================================================================
  // ACTIONS - High-level operations that update store and persist to storage
  // ============================================================================

  /**
   * Update the refresh and access tokens in state and persist them to native storage
   */
  const updateTokens = useCallback(
    async (tokens: { refreshToken?: string; accessToken?: string }) => {
      if (tokens.refreshToken !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_REFRESH_TOKEN,
          payload: [tokens.refreshToken],
        })
      }

      if (tokens.accessToken !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_ACCESS_TOKEN,
          payload: [tokens.accessToken],
        })
      }

      await persistTokens(tokens.refreshToken, tokens.accessToken)
    },
    [dispatch, persistTokens]
  )

  /**
   * Save the device registration (client ID, issuer and registration access token) in one step, then
   * keep the token in state.
   *
   * The save goes first and its failure is thrown: the previous registration is then still in place, and
   * the state still holds its token.
   */
  const saveRegistration = useCallback(
    async (registration: DeviceRegistration) => {
      await saveDeviceRegistration(registration, logger)

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN,
        payload: [registration.registrationAccessToken],
      })
    },
    [dispatch, logger]
  )

  /**
   * Clear the device registration (client ID and registration access token), then drop the token from
   * state. Delete the access and refresh tokens first (see clearDeviceRegistration).
   *
   * A copy of the client ID that an authorization request carried over from v3 can hold is removed first.
   * Unlock fills a missing client ID in from it (hydrateSecureState), so it would bring back a client ID the
   * server may have deleted, and ensureRegistered would then not register again.
   *
   * The clear goes first and its failure is thrown, so the state never says the device has no
   * registration while storage still holds one.
   */
  const clearRegistration = useCallback(async () => {
    await removeCarriedOverClientId()
    await clearDeviceRegistration(logger)

    dispatch({ type: BCDispatchAction.UPDATE_SECURE_REGISTRATION_ACCESS_TOKEN, payload: [] })
  }, [dispatch, logger, removeCarriedOverClientId])

  /**
   * Update user info in state and persist to native storage
   */
  const updateUserInfo = useCallback(
    async (userInfo: { birthdate?: Date; serial?: string; email?: string; isEmailVerified?: boolean }) => {
      if (userInfo.birthdate !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_BIRTHDATE,
          payload: [userInfo.birthdate],
        })
      }

      if (userInfo.serial !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_SERIAL,
          payload: [userInfo.serial],
        })
      }

      if (userInfo.email !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS,
          payload: [userInfo.email],
        })
      }

      if (userInfo.isEmailVerified !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_IS_EMAIL_VERIFIED,
          payload: [userInfo.isEmailVerified],
        })
      }

      const authRequestData: Partial<NativeAuthorizationRequest> = {}

      if (userInfo.birthdate) {
        authRequestData.birthdate = Math.floor(userInfo.birthdate.getTime() / 1000)
      }
      if (userInfo.serial) {
        authRequestData.csn = userInfo.serial
      }
      // Only persist as verifiedEmail when the email has actually been verified.
      // Otherwise an unverified email captured mid-flow would look verified after re-auth (see hydrateSecureState).
      if (userInfo.email && userInfo.isEmailVerified) {
        authRequestData.verifiedEmail = userInfo.email
      }

      if (Object.keys(authRequestData).length > 0) {
        await persistAuthorizationRequest(authRequestData)
      }

      // Persist email + verification flag to accountFlags so they survive auto-lock during verification.
      const accountFlagsData: AccountFlags = {}
      if (userInfo.email !== undefined) {
        accountFlagsData.emailAddress = userInfo.email
      }
      if (userInfo.isEmailVerified !== undefined) {
        accountFlagsData.isEmailVerified = userInfo.isEmailVerified
      }
      if (Object.keys(accountFlagsData).length > 0) {
        await persistAccountFlags(accountFlagsData)
      }
    },
    [dispatch, persistAuthorizationRequest, persistAccountFlags]
  )

  /**
   * Update device authorization codes in state and persist to native storage
   */
  const updateDeviceCodes = useCallback(
    async (codes: { deviceCode?: string; userCode?: string; deviceCodeExpiresAt?: Date }) => {
      if (codes.deviceCode !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE,
          payload: [codes.deviceCode],
        })
      }

      if (codes.userCode !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_USER_CODE,
          payload: [codes.userCode],
        })
      }

      if (codes.deviceCodeExpiresAt !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT,
          payload: [codes.deviceCodeExpiresAt],
        })
      }

      const authRequestData: Partial<NativeAuthorizationRequest> = {}

      if (codes.deviceCode) {
        authRequestData.deviceCode = codes.deviceCode
      }
      if (codes.userCode) {
        authRequestData.userCode = codes.userCode
      }
      if (codes.deviceCodeExpiresAt) {
        authRequestData.expiry = Math.floor(codes.deviceCodeExpiresAt.getTime() / 1000)
      }

      if (Object.keys(authRequestData).length > 0) {
        await persistAuthorizationRequest(authRequestData)
      }

      // (Re)schedule the local "verify by ..." reminders off the latest expiry. This fires on the
      // initial device-authorization and again whenever the server extends the deadline, so the
      // reminders always track the current expiry. Cancellation happens at terminal states (completion,
      // agent-cancel, reset) — not here and not on lock/logout, so reminders survive the user closing
      // the app mid-verification.
      if (codes.deviceCodeExpiresAt) {
        const formattedDate = codes.deviceCodeExpiresAt.toLocaleString(t('BCSC.LocaleStringFormat'), {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })
        // doesn't throw
        void scheduleVerificationReminders(
          codes.deviceCodeExpiresAt,
          {
            title: t('BCSC.VerificationReminder.Title'),
            body: t('BCSC.VerificationReminder.Body', { date: formattedDate }),
          },
          logger
        )
      }
    },
    [dispatch, persistAuthorizationRequest, t, logger]
  )

  /**
   * Clear device authorization codes from state and native storage.
   *
   * Used when the user abandons a flow that issued a device code (e.g. backing out of a
   * device transfer) so a later verification flow doesn't silently reuse an authorization
   * with no identity attached. Clearing codes that don't exist succeeds.
   */
  const clearDeviceCodes = useCallback(async () => {
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE, payload: [] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_CODE, payload: [] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT, payload: [] })

    try {
      const existingData = await getAuthorizationRequest()
      if (!existingData) {
        return
      }

      const remainingData = { ...existingData }
      delete remainingData.deviceCode
      delete remainingData.userCode
      delete remainingData.expiry
      await setAuthorizationRequest(remainingData)
      logger.info('Device authorization codes cleared from native storage')
    } catch (error) {
      logger.error('Failed to clear device authorization codes:', error as Error)
      throwNativeBcscError(error)
    }
  }, [dispatch, logger])

  /**
   * Clear the authorization request record from native storage entirely.
   */
  const clearAuthorizationRequest = useCallback(async () => {
    try {
      await deleteAuthorizationRequest()
      logger.info('Authorization request cleared from native storage')
    } catch (error) {
      logger.error('Failed to clear authorization request:', error as Error)
      throwNativeBcscError(error)
    }
  }, [logger])

  /**
   * Persist the identification process type to native storage, then update it in state.
   * Process value determines which verification flow to use (e.g., 'IDIM L3 Remote BCSC Photo Identity Verification').
   *
   * State changes only after the native write succeeds, so a failed write leaves the previous process in
   * place rather than one native storage doesn't hold.
   */
  const updateCardProcess = useCallback(
    async (cardProcess: BCSCCardProcess | undefined | null) => {
      if (cardProcess !== undefined) {
        await persistAuthorizationRequest({ cardProcess: cardProcess ?? undefined })
      }

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_CARD_PROCESS,
        payload: [cardProcess],
      })
    },
    [dispatch, persistAuthorizationRequest]
  )

  /**
   * Update user metadata (for non-BCSC verification) in state and persist to native storage.
   * Stores address data in authorizationRequest to match IAS apps behavior.
   */
  const updateUserMetadata = useCallback(
    async (userMetadata: NonBCSCUserMetadata | null) => {
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_USER_METADATA,
        payload: [userMetadata],
      })

      // Persist address to authorizationRequest to match IAS apps
      // This ensures data survives app restarts during verification
      const authRequestData: Partial<NativeAuthorizationRequest> = {}

      if (userMetadata?.address) {
        const mergedStreetAddress = userMetadata.address.streetAddress2
          ? `${userMetadata.address.streetAddress}\n${userMetadata.address.streetAddress2}`
          : userMetadata.address.streetAddress

        authRequestData.address = {
          streetAddress: mergedStreetAddress,
          locality: userMetadata.address.city,
          postalCode: userMetadata.address.postalCode,
          country: userMetadata.address.country,
          region: userMetadata.address.province,
        }
      }

      if (userMetadata?.name) {
        authRequestData.firstName = userMetadata.name.first
        authRequestData.lastName = userMetadata.name.last
        authRequestData.middleNames = userMetadata.name.middle
      }

      if (Object.keys(authRequestData).length > 0) {
        await persistAuthorizationRequest(authRequestData)
      }
    },
    [dispatch, persistAuthorizationRequest]
  )

  /**
   * Keep the residential address form as the user left it, in memory only. Unlike the other
   * updates here nothing is written to native storage: the draft lives for the signed-in session and
   * is dropped with the rest of the secure state on lock, logout or a verification reset, so only a
   * submitted address (see updateUserMetadata) survives. Pass undefined to discard it.
   */
  const updateResidentialAddressDraft = useCallback(
    (draft: ResidentialAddressDraft | undefined) => {
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_RESIDENTIAL_ADDRESS_DRAFT,
        payload: [draft],
      })
    },
    [dispatch]
  )

  /**
   * Update verification status: persists the credential record (the marker hydration reads on every
   * unlock, kept in the v3 format for rollback) and then updates the store. When marking as verified,
   * stores the credential object; when unverified, removes it.
   *
   * The native write goes first and its failure is thrown: a session that says verified while the next
   * unlock says otherwise is the status mismatch this ordering rules out.
   */
  const updateVerified = useCallback(
    async (verified: boolean) => {
      if (verified) {
        const account = await getAccount()
        if (!account) {
          throw new Error('Cannot mark as verified: no account found')
        }
        if (!isAccountRegistered(account)) {
          throw new Error('Cannot mark as verified: the account has no registration')
        }

        await setCredential(createVerifiedCredential(account.issuer, account.clientID, store.bcscSecure.cardProcess))
      } else {
        await deleteCredential()
      }

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_VERIFIED,
        payload: [verified],
      })
      if (verified) {
        // The saved account details describe the registration this record replaces; the next check saves the new ones
        dispatch({
          type: BCDispatchAction.UPDATE_CREDENTIAL_METADATA,
          payload: [undefined],
        })
        // Verification is finished: nothing is left to resume on launch, and the user is no longer a
        // first-time verifier (a later re-verification, e.g. a renewal, starts from Home)
        dispatch({
          type: BCDispatchAction.SET_VERIFICATION_STARTED,
          payload: [false],
        })
        dispatch({
          type: BCDispatchAction.SET_VERIFICATION_SKIPPED,
          payload: [true],
        })
        // Clean up scheduled verification reminders, the user is verified
        await cancelVerificationReminders(logger)
      }
    },
    [dispatch, logger, store.bcscSecure.cardProcess]
  )

  /**
   * Enters (or re-enters) the verification flow: RootStack shows the VerifyStack while the user is in
   * the verify flow, and marking it started makes every later launch resume it until the user is verified.
   */
  const continueVerificationProcess = useCallback(() => {
    dispatch({
      type: BCDispatchAction.SET_VERIFICATION_STARTED,
      payload: [true],
    })
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_IN_VERIFY_FLOW,
      payload: [true],
    })
  }, [dispatch])

  /**
   * Update wallet key in state
   * This is the PBKDF2 hash of the PIN used for Askar wallet encryption
   */
  const updateWalletKey = useCallback(
    (walletKey?: string) => {
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_WALLET_KEY,
        payload: [walletKey],
      })
    },
    [dispatch]
  )

  /**
   * Update account flags in state and persist to native storage
   */
  const updateAccountFlags = useCallback(
    async (flags: AccountFlags) => {
      if (flags.isEmailVerified !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_IS_EMAIL_VERIFIED,
          payload: [flags.isEmailVerified],
        })
      }
      if (flags.userSkippedEmailVerification !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_USER_SKIPPED_EMAIL_VERIFICATION,
          payload: [flags.userSkippedEmailVerification],
        })
      }
      if (flags.emailAddress !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS,
          payload: [flags.emailAddress],
        })
      }
      if (flags.temporaryEmailId !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_TEMPORARY_EMAIL_ID,
          payload: [flags.temporaryEmailId],
        })
      }
      if (flags.userSubmittedVerificationVideo !== undefined) {
        dispatch({
          type: BCDispatchAction.UPDATE_SECURE_USER_SUBMITTED_VERIFICATION_VIDEO,
          payload: [flags.userSubmittedVerificationVideo],
        })
      }

      await persistAccountFlags(flags)
    },
    [dispatch, persistAccountFlags]
  )

  /**
   * Clear account flags from state and native storage
   */
  const clearAccountFlags = useCallback(() => {
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_IS_EMAIL_VERIFIED,
      payload: [undefined],
    })
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_USER_SKIPPED_EMAIL_VERIFICATION,
      payload: [undefined],
    })
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_EMAIL_ADDRESS,
      payload: [undefined],
    })
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_TEMPORARY_EMAIL_ID,
      payload: [undefined],
    })
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_USER_SUBMITTED_VERIFICATION_VIDEO,
      payload: [undefined],
    })
  }, [dispatch])

  /**
   * Update verification request data in secure state and persist to native storage.
   * The ID is persisted as backCheckVerificationId in authorization request (matching v3).
   * The SHA is kept in memory only (not persisted, matching v3 behavior).
   */
  const updateVerificationRequest = useCallback(
    async (verificationRequestId: string | undefined, verificationRequestSha: string | null) => {
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_ID,
        payload: [verificationRequestId],
      })

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_REQUEST_SHA,
        payload: [verificationRequestSha],
      })

      try {
        // Persist ID to authorization request (SHA is not persisted in v3)
        await persistAuthorizationRequest({ backCheckVerificationId: verificationRequestId })
      } catch (error) {
        logger.warn(
          `[updateVerificationRequest] Failed to persist verification request id: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      }
    },
    [dispatch, persistAuthorizationRequest, logger]
  )

  /**
   * Update verification options in secure state and persist to native storage
   */
  const updateVerificationOptions = useCallback(
    async (verificationOptions: DeviceVerificationOption[]) => {
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_VERIFICATION_OPTIONS,
        payload: [verificationOptions],
      })

      // Persist as space-separated string to match v3 format
      const verificationOptionsString = verificationOptions.join(' ')
      await persistAuthorizationRequest({ verificationOptions: verificationOptionsString })
    },
    [dispatch, persistAuthorizationRequest]
  )

  /**
   * Add a new evidence type to secure state and persist to native storage
   */
  const addEvidenceType = useCallback(
    async (evidenceType: EvidenceType) => {
      const updatedEvidence = [...store.bcscSecure.additionalEvidenceData, { evidenceType, metadata: [] }]

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      // Persist the updated evidence data
      await persistEvidenceData(updatedEvidence)
    },
    [dispatch, persistEvidenceData, store.bcscSecure.additionalEvidenceData]
  )

  /**
   * Update evidence metadata for a specific evidence type and persist to native storage
   */
  const updateEvidenceMetadata = useCallback(
    async (evidenceType: EvidenceType, metadata: PhotoMetadata[], barcodes?: BarcodePayload[]) => {
      const updatedEvidence = store.bcscSecure.additionalEvidenceData.map((evidence) =>
        evidence.evidenceType?.evidence_type === evidenceType.evidence_type
          ? { ...evidence, metadata, barcodes }
          : evidence
      )

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      await persistEvidenceData(updatedEvidence)
    },
    [dispatch, persistEvidenceData, store.bcscSecure.additionalEvidenceData]
  )

  /**
   * Update document number for a specific evidence type and persist to native storage
   */
  const updateEvidenceDocumentNumber = useCallback(
    async (evidenceType: EvidenceType, documentNumber: string) => {
      const updatedEvidence = store.bcscSecure.additionalEvidenceData.map((evidence) =>
        evidence.evidenceType?.evidence_type === evidenceType.evidence_type ? { ...evidence, documentNumber } : evidence
      )

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      await persistEvidenceData(updatedEvidence)
    },
    [dispatch, persistEvidenceData, store.bcscSecure.additionalEvidenceData]
  )

  /**
   * Remove a specific evidence type from secure state and persist to native storage
   *
   * @param evidenceType The evidence type to remove
   * @returns The evidence metadata left
   */
  const removeEvidenceByType = useCallback(
    async (evidenceType: EvidenceType) => {
      const updatedEvidence = store.bcscSecure.additionalEvidenceData.filter(
        (evidence) => evidence.evidenceType?.evidence_type !== evidenceType.evidence_type
      )

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      await persistEvidenceData(updatedEvidence)

      return updatedEvidence
    },
    [dispatch, persistEvidenceData, store.bcscSecure.additionalEvidenceData]
  )

  /**
   * Remove incomplete evidence entries and persist to native storage
   *
   * @param evidence Array of evidence metadata to filter and persist
   * @returns An updated list of evidence metadata with incomplete entries removed
   */
  const removeIncompleteEvidence = useCallback(
    async (evidence: EvidenceMetadata[]) => {
      if (!evidence.length) {
        return []
      }

      // Filter out incomplete evidence (those without photo metadata)
      const updatedEvidence = evidence.filter((item) => isCardEvidenceComplete(item))

      if (updatedEvidence.length === evidence.length) {
        // Only persist if there was a change to avoid unnecessary writes
        return evidence
      }

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      await persistEvidenceData(updatedEvidence)

      return updatedEvidence
    },
    [dispatch, persistEvidenceData]
  )

  /**
   * Keep only the first `count` evidence entries (dropping the rest) and persist. Used when the user
   * navigates back to an evidence-type list to release the ID(s) selected from that list onward so
   * they can be picked again, while keeping the ones collected before it.
   *
   * @param evidence Current evidence metadata array
   * @param count Number of leading entries to keep
   * @returns The kept evidence metadata array
   */
  const truncateEvidence = useCallback(
    async (evidence: EvidenceMetadata[], count: number) => {
      if (evidence.length <= count) {
        return evidence
      }

      const kept = evidence.slice(0, count)
      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [kept],
      })
      await persistEvidenceData(kept)

      return kept
    },
    [dispatch, persistEvidenceData]
  )

  /**
   * Remove abandoned evidence entries (a card was selected but no photos were ever
   * captured) and persist the result.
   *
   * Unlike {@link removeIncompleteEvidence}, this PRESERVES evidence whose photos are all
   * captured but whose document number is still pending — the state a user is in while on
   * EvidenceIDCollection. This is used during hydration (which runs on every unlock) so
   * locking the app mid-collection doesn't discard the captured photos; the user resumes
   * on EvidenceIDCollection instead of being bounced to the start of the ID flow.
   *
   * @param evidence Array of evidence metadata to filter and persist
   * @returns An updated list with abandoned (never-captured) entries removed
   */
  const removeAbandonedEvidence = useCallback(
    async (evidence: EvidenceMetadata[]) => {
      if (!evidence.length) {
        return []
      }

      const updatedEvidence = evidence.filter(
        (item) => isCardEvidenceComplete(item) || isEvidenceAwaitingDocumentNumber(item)
      )

      if (updatedEvidence.length === evidence.length) {
        // Only persist if there was a change to avoid unnecessary writes
        return evidence
      }

      dispatch({
        type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
        payload: [updatedEvidence],
      })

      await persistEvidenceData(updatedEvidence)

      return updatedEvidence
    },
    [dispatch, persistEvidenceData]
  )

  /**
   * Clear all additional evidence data and persist to native storage
   */
  const clearAdditionalEvidence = useCallback(async () => {
    // Clear evidence by persisting an empty array
    dispatch({
      type: BCDispatchAction.UPDATE_SECURE_EVIDENCE_METADATA,
      payload: [[]],
    })

    await persistEvidenceData([])
  }, [dispatch, persistEvidenceData])

  /**
   * Update a saved service bookmark status and persist to native storage.
   * Updates the in-memory store immediately, then writes through to native storage
   * to maintain v3 compatibility.
   *
   * @param clientRefId The service client_ref_id
   * @param bookmarked Whether to bookmark (true) or unbookmark (false)
   * @param metadata Optional additional metadata about the service (clientName, etc.)
   */
  const updateSavedService = useCallback(
    async (clientRefId: string, bookmarked: boolean, metadata?: Partial<NativeSavedService>) => {
      // Update in-memory store immediately
      if (bookmarked) {
        dispatch({ type: BCDispatchAction.ADD_SAVED_SERVICE, payload: [clientRefId] })
      } else {
        dispatch({ type: BCDispatchAction.REMOVE_SAVED_SERVICE, payload: [clientRefId] })
      }

      // Write through to native storage for v3 compatibility
      try {
        const existingServices = await getSavedServices()
        const existingIndex = existingServices.findIndex((s: NativeSavedService) => s.clientRefId === clientRefId)

        let updatedServices: NativeSavedService[]
        if (existingIndex >= 0) {
          // Update existing entry
          updatedServices = existingServices.map((s: NativeSavedService) =>
            s.clientRefId === clientRefId ? { ...s, ...metadata, bookmarked, lastUsed: Date.now() / 1000 } : s
          )
        } else if (bookmarked) {
          // Add new entry
          updatedServices = [
            ...existingServices,
            {
              clientRefId,
              bookmarked: true,
              dateAdded: Date.now() / 1000,
              lastUsed: Date.now() / 1000,
              ...metadata,
            },
          ]
        } else {
          // Removing a service that doesn't exist in native storage — no-op
          updatedServices = existingServices
        }

        await setSavedServices(updatedServices)
        logger.info(`Saved service ${clientRefId} ${bookmarked ? 'bookmarked' : 'unbookmarked'}`)
      } catch (error) {
        logger.error('Failed to persist saved service update:', error as Error)
      }
    },
    [dispatch, logger]
  )

  // ============================================================================
  // HYDRATION & CLEARING - Loading and clearing secure state
  // ============================================================================

  /**
   * Loads sensitive data from native secure storage and dispatches to store.
   * Call this after successful authentication.
   */
  const hydrateSecureState = useCallback(async () => {
    try {
      logger.info('Hydrating secure state from native storage...')

      // The registration (client ID, issuer and its token) is read through its owner, from this account
      const account = await getAccount()

      // Load the rest from native storage in parallel
      const [
        registration,
        authRequest,
        refreshTokenObj,
        accessTokenObj,
        accountFlags,
        evidenceData,
        credential,
        nativeSavedServices,
      ] = await Promise.all([
        readStoredDeviceRegistration(account),
        getAuthorizationRequest(),
        getToken(TokenType.Refresh),
        getToken(TokenType.Access),
        getAccountFlags(),
        getEvidence(),
        getCredential(),
        getSavedServices(),
      ])

      const refreshToken = refreshTokenObj?.token
      const accessToken = accessTokenObj?.token

      let { issuer, clientId: clientID, registrationAccessToken } = registration
      // The token storage holds. One the server rotates during this unlock differs from it until it is saved.
      let savedRegistrationAccessToken = registrationAccessToken
      const tokenClientID = getRegistrationTokenClientId(registrationAccessToken)

      // An account that has not registered yet has no client ID, no tokens, and nothing to fill one in
      // from. A refresh token without a client ID is not that: it is a registration that lost its client ID.
      const fillInClientID = registrationAccessToken ? tokenClientID : authRequest?.clientID
      const isUnregistered = Boolean(
        issuer && !clientID && !registrationAccessToken && !refreshToken && !fillInClientID
      )

      if (account && (!issuer || !clientID) && !isUnregistered) {
        // A missing issuer or clientID breaks refresh. Prefer the registration token's `aud`; the
        // authorization request (possibly re-imported from v3) is the fallback only when there is no token.
        const clientIDSource = registrationAccessToken ? 'registration token' : 'authorization request'
        logger.warn(
          `[hydrateSecureState] Account missing required fields: issuer=${!issuer ? 'MISSING' : 'OK'}, clientID=${!clientID ? 'MISSING' : 'OK'}. Attempting recovery (clientID source: ${clientIDSource}).`
        )

        try {
          issuer = issuer || authRequest?.issuer
          clientID = clientID || fillInClientID

          if (issuer && clientID) {
            // Only the recovered fields change: the stored token, if there is one, is left as it is.
            logger.info(
              `[hydrateSecureState] Recovered issuer/clientID (clientID source: ${clientIDSource}); updating account`
            )
            await fillInDeviceRegistration({ clientId: clientID, issuer }, logger)
          } else {
            logger.warn(
              `[hydrateSecureState] Could not recover account fields: issuer=${issuer ? 'OK' : 'MISSING'}, clientID=${clientID ? 'OK' : 'MISSING'}`
            )
          }
        } catch (error) {
          logger.warn(
            `[hydrateSecureState] Failed to update account with recovered values: ${error instanceof Error ? error.message : String(error)}`
          )
        }
      }

      // Android only: iOS keeps its tokens in the keychain under the client ID, so switching the ID
      // there would make every stored token unreadable.
      const driftDetected = Boolean(
        Platform.OS === 'android' &&
          account &&
          issuer &&
          clientID &&
          tokenClientID &&
          registrationAccessToken &&
          clientID !== tokenClientID
      )

      // Saves a registration access token the server rotated during this unlock, with the client ID the
      // account holds. Returns whether storage now holds the token in use.
      const saveRotatedRegistrationAccessToken = async (): Promise<boolean> => {
        if (!registrationAccessToken || registrationAccessToken === savedRegistrationAccessToken) {
          return true
        }
        if (!clientID || !issuer) {
          return false
        }

        try {
          await saveRegistration({ clientId: clientID, issuer, registrationAccessToken })
          savedRegistrationAccessToken = registrationAccessToken
          return true
        } catch {
          return false
        }
      }

      // Switches the account to the client ID the registration token was issued for, but only after the
      // server confirms that registration. Returns whether the local clientID now equals the token's.
      const repairClientIdDrift = async (): Promise<boolean> => {
        // Narrowing only: the enclosing refresh branch guarantees apiClient, driftDetected the rest.
        if (!apiClient || !account || !issuer || !tokenClientID || !registrationAccessToken) {
          return false
        }

        logger.warn(
          '[hydrateSecureState] event=client_id_drift_detected stored client ID differs from registration token'
        )
        const confirmation = await confirmRegistrationClientId(apiClient, tokenClientID, registrationAccessToken)

        // The server revokes the old token when it rotates, so the new one is kept whatever the outcome.
        if (confirmation.status !== 'request_failed' && confirmation.newRegistrationAccessToken) {
          registrationAccessToken = confirmation.newRegistrationAccessToken
        }

        if (confirmation.status !== 'confirmed') {
          // Not switching, so a rotated token is saved with the client ID the account already holds
          if (!(await saveRotatedRegistrationAccessToken())) {
            logger.error('[hydrateSecureState] event=client_id_drift_rejected reason=persist_failed')
            return false
          }

          const httpStatus = confirmation.status === 'request_failed' ? (confirmation.httpStatus ?? 'none') : 'none'
          logger.warn(
            `[hydrateSecureState] event=client_id_drift_rejected reason=${confirmation.status} http_status=${httpStatus}`
          )
          return false
        }

        try {
          // One save: the confirmed client ID together with its token, rotated or not
          await saveRegistration({ clientId: tokenClientID, issuer, registrationAccessToken })
          clientID = tokenClientID
          savedRegistrationAccessToken = registrationAccessToken
        } catch {
          // Nothing was switched. A rotated token is still saved, at the end of hydration.
          logger.error('[hydrateSecureState] event=client_id_drift_rejected reason=persist_failed')
          return false
        }

        logger.info(
          '[hydrateSecureState] event=client_id_drift_repaired account client ID now matches registration token'
        )
        return true
      }

      let freshTokens: TokenResponse | null = null
      // Populated when the recovery probe (or the no-match re-registration fallback) surfaces a
      // rotated registration_access_token — always persisted below when present, regardless of
      // which branch this ends up taking (RFC 7592: the reg token may rotate on GET or PUT).
      let recoveredRegistrationAccessToken: string | undefined
      // Production never rotates the refresh token, so its `exp` is the device credential's
      // 5-year lifetime (#4654): when expired, skip the refresh and key recovery — renewal is the only fix.
      const refreshTokenExpired = isRefreshTokenExpired(refreshToken, new Date())

      if (refreshTokenExpired) {
        logger.warn(
          '[hydrateSecureState] event=refresh_token_expired stored refresh token is past its exp; skipping refresh and key recovery — account renewal required'
        )
      } else if (refreshToken && apiClient && isClientReady) {
        try {
          freshTokens = await apiClient.getTokensForRefreshToken(refreshToken)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          logger.error(`[hydrateSecureState] Failed to refresh tokens with stored refresh token: ${message}`)

          // Retries the refresh once after a recovery strategy, logging under a shared label.
          const retryRefreshAfter = async (strategyLabel: string): Promise<TokenResponse | null> => {
            try {
              const tokens = await apiClient.getTokensForRefreshToken(refreshToken)
              logger.info(`[hydrateSecureState] token refresh succeeded after ${strategyLabel}`)
              return tokens
            } catch (retryError) {
              const retryMessage = retryError instanceof Error ? retryError.message : String(retryError)
              logger.error(`[hydrateSecureState] token refresh still failed after ${strategyLabel}: ${retryMessage}`)
              return null
            }
          }

          if (isAppError(error, AppEventCode.INVALID_TOKEN)) {
            // Server rejected a locally-valid token: stop here so the user sees one alert, not several.
            // A signing-key mismatch (#4166) never carries INVALID_TOKEN, so key recovery is unaffected.
            logger.error(
              '[hydrateSecureState] event=refresh_token_rejected server rejected a locally-valid refresh token (invalid_token); skipping key recovery'
            )
          } else if (isAppError(error, AppEventCode.CLOCK_SKEW_ERROR)) {
            // The keys are fine: the refresh was refused, or its assertion rejected, for the device clock
            logger.warn(
              '[hydrateSecureState] event=clock_skew token refresh failed on the device clock; skipping key recovery'
            )
          } else {
            // Only a 401 naming an unknown client, or one that doesn't own the token, proves the stored ID is
            // bad. Other 401s (bad signature) and network/timeout/5xx go straight to key recovery.
            if (driftDetected && isUnusableClientIdError(error)) {
              const repaired = await repairClientIdDrift()
              if (repaired) {
                freshTokens = await retryRefreshAfter('client id repair')
              }
            }

            if (!freshTokens && clientID && registrationAccessToken) {
              logger.info('[hydrateSecureState] Attempting key recovery in case of signing key mismatch...')
              const recovery = await performKeyRecovery(apiClient, clientID, registrationAccessToken, logger)
              recoveredRegistrationAccessToken = recovery.newRegistrationAccessToken

              if (recovery.status === KeyRecoveryStatus.Recovered) {
                freshTokens = await retryRefreshAfter('key recovery')
              } else if (recovery.status === KeyRecoveryStatus.NoMatch) {
                logger.info(
                  '[hydrateSecureState] No local key matches server jwks; attempting to re-register the newest local key...'
                )
                const reRegisterResult = await reRegisterNewestKey(
                  apiClient,
                  clientID,
                  recoveredRegistrationAccessToken ?? registrationAccessToken,
                  logger
                )
                recoveredRegistrationAccessToken =
                  reRegisterResult.newRegistrationAccessToken ?? recoveredRegistrationAccessToken

                if (reRegisterResult.success) {
                  freshTokens = await retryRefreshAfter('re-registration')
                } else {
                  logger.warn(
                    '[hydrateSecureState] Re-registration of newest local key did not succeed; tokens remain stale.'
                  )
                }
              } else {
                logger.warn('[hydrateSecureState] Key recovery did not occur or did not succeed; tokens remain stale.')
              }
            }
          }
        }
      }

      // A token the recovery probe or the re-registration surfaced replaces the one in use
      registrationAccessToken = recoveredRegistrationAccessToken ?? registrationAccessToken

      // Computed once and used for both the keychain write-back and the store, so the
      // HYDRATE_SECURE_STATE dispatch below can't clobber a refreshed or rotated token.
      const effectiveTokens = {
        refreshToken: freshTokens?.refresh_token ?? refreshToken,
        registrationAccessToken,
        accessToken: freshTokens?.access_token ?? accessToken,
      }

      // A keychain write failure here used to abort an already-successful unlock and surface as
      // "Device Authentication Failed" (#4645). The tokens are in memory either way, and the next
      // unlock refreshes from the stored token again, so log and continue.
      try {
        await updateTokens({ refreshToken: effectiveTokens.refreshToken, accessToken: effectiveTokens.accessToken })
      } catch (error) {
        logger.error('[hydrateSecureState] Failed to persist tokens; continuing with in-memory tokens', error as Error)
      }

      // The registration access token is written only when the server rotated it: the server has
      // revoked the stored one. Same as above, a failed write must not fail the unlock.
      if (!(await saveRotatedRegistrationAccessToken())) {
        logger.error(
          '[hydrateSecureState] Failed to persist the rotated registration access token; continuing with it in memory'
        )
      }

      // Reconstruct userMetadata from authorizationRequest (matches IAS apps)
      let userMetadata: NonBCSCUserMetadata | undefined = undefined
      if (authRequest?.address || authRequest?.firstName || authRequest?.lastName) {
        userMetadata = {}

        if (authRequest.address) {
          const [streetAddress, streetAddress2] = (authRequest.address.streetAddress || '').split('\n')
          userMetadata.address = {
            streetAddress: streetAddress || '',
            postalCode: authRequest.address.postalCode || '',
            city: authRequest.address.locality || '',
            province: (authRequest.address.region as ProvinceCode) || 'BC',
            country: 'CA',
          }
          if (streetAddress2) {
            userMetadata.address.streetAddress2 = streetAddress2
          }
        }

        if (authRequest.firstName || authRequest.lastName) {
          userMetadata.name = {
            first: stripDisallowedNameCharacters(authRequest.firstName),
            last: stripDisallowedNameCharacters(authRequest.lastName),
            middle:
              authRequest.middleNames !== undefined
                ? stripDisallowedNameCharacters(authRequest.middleNames)
                : undefined,
          }
        }
      }

      let cleanedEvidence = evidenceData
      try {
        // Only drop abandoned selections (no photos captured). Evidence that has its photos
        // but no document number yet is in-progress collection — preserve it so a user who
        // locked the app on EvidenceIDCollection can resume there instead of losing the photo.
        cleanedEvidence = await removeAbandonedEvidence(evidenceData)
      } catch (error) {
        // If removing abandoned evidence fails, log the error but continue hydration
        logger.error('Error removing abandoned evidence during hydration:', error as Error)
      }

      const cardProcess = hydrateCardProcess(authRequest, cleanedEvidence)

      // The credential record is the persisted "verified" marker, written when the user finishes setup
      // (see updateVerified). A device can hold a refresh token IAS still accepts without that record:
      // the finish step never ran, or its write failed. Treating such a device as unverified is the
      // status mismatch users report, so once IAS has confirmed the device by issuing fresh tokens the
      // record is restored. Not while a started verification is still being resumed: that resume ends
      // on the finish step, which also sets the nickname and clears the authorization request.
      let restoredCredential: CredentialInfo | null = null
      if (!credential && refreshToken) {
        if (freshTokens && issuer && clientID && store.bcsc.verificationStarted !== true) {
          try {
            restoredCredential = createVerifiedCredential(issuer, clientID, cardProcess)
            await setCredential(restoredCredential)
            logger.info(
              '[hydrateSecureState] event=verified_credential_restored no credential record, but IAS accepted the stored refresh token; record restored'
            )
          } catch (error) {
            restoredCredential = null
            logger.error(
              '[hydrateSecureState] Failed to restore the verified credential record; continuing as not verified',
              error as Error
            )
          }
        } else {
          logger.warn('[hydrateSecureState] No credential record but a refresh token exists; treating as not verified')
        }
      }

      const record = credential ?? restoredCredential
      const credentialDeactivated = isCredentialDeactivated(record)
      // A cancelled or expired record still counts as verified, matching the verification rule
      const verified = Boolean(record)

      // A verified account with no refresh token is unrecoverable
      const sessionRecoveryRequired = Boolean(verified && account && !refreshToken)

      // Extract bookmarked service IDs from native client metadata
      const savedServices = (nativeSavedServices ?? [])
        .filter((s: NativeSavedService) => s.bookmarked)
        .map((s: NativeSavedService) => s.clientRefId)

      const secureData: BCSCSecureState = {
        isHydrated: true,

        birthdate: authRequest?.birthdate ? new Date(authRequest.birthdate * 1000) : undefined,
        serial: authRequest?.csn,
        isEmailVerified: accountFlags.isEmailVerified || !!authRequest?.verifiedEmail,
        deviceCode: authRequest?.deviceCode,
        userCode: authRequest?.userCode,
        deviceCodeExpiresAt: authRequest?.expiry ? new Date(authRequest.expiry * 1000) : undefined,
        cardProcess,
        securityMethod: account?.securityMethod,

        ...effectiveTokens,

        verified,
        credentialDeactivated,
        inVerifyFlow: false,

        userSkippedEmailVerification: accountFlags.userSkippedEmailVerification,
        emailAddress: accountFlags.emailAddress ?? authRequest?.verifiedEmail,
        temporaryEmailId: accountFlags.temporaryEmailId,
        userSubmittedVerificationVideo: accountFlags.userSubmittedVerificationVideo,

        // Parse verificationOptions from space-separated string to array
        verificationOptions: authRequest?.verificationOptions
          ? (authRequest.verificationOptions.split(' ') as DeviceVerificationOption[])
          : undefined,

        verificationRequestId: authRequest?.backCheckVerificationId,
        additionalEvidenceData: cleanedEvidence,
        userMetadata,
        savedServices,

        sessionRecoveryRequired,
      }

      logger.debug(`Hydrated secure data: ${JSON.stringify(secureData, null, 2)}`)

      dispatch({
        type: BCDispatchAction.HYDRATE_SECURE_STATE,
        payload: [secureData],
      })

      logger.info('Secure state hydrated successfully')
    } catch (error) {
      logger.error('Failed to hydrate secure state:', error as Error)
      // Native read failures map to a distinct storage error (raw code preserved); an error already
      // mapped downstream (e.g. token persistence) passes through the mapper unchanged.
      throwNativeBcscError(error)
    }
  }, [
    logger,
    apiClient,
    isClientReady,
    updateTokens,
    saveRegistration,
    removeAbandonedEvidence,
    dispatch,
    store.bcsc.verificationStarted,
  ])

  /**
   * Clears secure state from store (does not delete from native storage).
   * Call this on logout or app lock.
   */
  const clearSecureState = useCallback(
    (secureState?: Partial<BCSCSecureState>) => {
      logger.info('Clearing secure state from memory')
      dispatch({
        type: BCDispatchAction.CLEAR_SECURE_STATE,
        payload: [secureState],
      })
    },
    [logger, dispatch]
  )

  /**
   * Logs out the user by clearing secure state from memory and marking as not authenticated.
   * Does NOT delete persisted data from native storage.
   */
  const logout = useCallback(() => {
    logger.info('Logging out user - clearing secure state and marking as not authenticated')
    clearSecureState()
    dispatch({ type: BCDispatchAction.SET_HAS_ACCOUNT, payload: [true] })
    dispatch({
      type: DispatchAction.DID_AUTHENTICATE,
      payload: [false],
    })
  }, [logger, clearSecureState, dispatch])

  /**
   * Completely removes sensitive data from native storage.
   * Call this on account removal, before `removeAccount`, which also takes the registration with it.
   */
  const deleteSecureData = useCallback(async () => {
    try {
      await Promise.all([
        deleteAuthorizationRequest(),
        deleteAccountFlags(),
        deleteEvidence(),
        deleteSavedServices(),
        deleteCredential(),
        deleteToken(TokenType.Refresh),
        deleteToken(TokenType.Access),
      ])
      // After the other tokens: iOS stores them under the client ID this clears. Best effort, so a failed
      // clear cannot stop a factory reset: removing the account next takes the registration with it.
      try {
        await clearDeviceRegistration(logger)
      } catch {
        // clearDeviceRegistration has logged the cause
        logger.warn('Registration not cleared; continuing, as removing the account removes it')
      }
      // doesn't throw
      await cancelVerificationReminders(logger)
      logger.info('Secure data deleted from native storage')
    } catch (error) {
      logger.error('Failed to delete secure data:', error as Error)
      throwNativeBcscError(error)
    }
  }, [logger])

  /**
   *  Deletes all verification artifacts from native storage but preserves tokens.
   *  Use this when resetting verification but not account.
   */
  const deleteVerificationData = useCallback(async () => {
    try {
      await Promise.all([deleteAuthorizationRequest(), deleteAccountFlags(), deleteEvidence(), deleteCredential()])
      // doesn't throw
      await cancelVerificationReminders(logger)
      logger.info('Verification data deleted from native storage')
    } catch (error) {
      logger.error('Failed to delete verification data:', error as Error)
      throwNativeBcscError(error)
    }
  }, [logger])

  /**
   * Deletes card info (birthdate and serial) from native storage, then from secure state. Other
   * authorization request fields are kept.
   *
   * The scanner persists the serial and birthdate before the backend accepts the card, so a rejected
   * card's data would otherwise be restored on the next unlock and pre-filled for another ID.
   *
   * State changes only after the native write succeeds, so a failure leaves the two in step.
   */
  const deleteCardInfo = useCallback(async () => {
    try {
      const existingData = await getAuthorizationRequest()
      if (existingData) {
        const remainingData = { ...existingData }
        delete remainingData.csn
        delete remainingData.birthdate
        await setAuthorizationRequest(remainingData)
        logger.info('Card info cleared from native storage')
      }
    } catch (error) {
      logger.error('Failed to clear card info:', error as Error)
      throwNativeBcscError(error)
    }

    dispatch({ type: BCDispatchAction.UPDATE_SECURE_BIRTHDATE, payload: [undefined] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_SERIAL, payload: [undefined] })
  }, [dispatch, logger])

  /**
   * Handles successful authentication by updating wallet key, hydrating state, and dispatching auth success.
   * Call this after setPIN, setupDeviceSecurity, unlockWithDeviceSecurity, or verifyPIN succeeds.
   * Enter PIN and Create PIN wait for it on their button, so the root slides from that screen into the next
   * phase. The device-auth callers wait under the loading overlay, the backdrop of the OS prompt: release it
   * in the same continuation as this resolves (no `await` in between). SUCCESSFUL_AUTH changes the root's
   * route, and the overlay provider keeps a shown overlay up through the commit its release lands in, so the
   * change is rendered beneath it, as a cut rather than a slide, and the stack it mounts extends the overlay
   * for its own wait.
   * @param walletKey wallet key (PBKDF2 hash of PIN) for Askar wallet encryption
   */
  const handleSuccessfulAuth = useCallback(
    async (walletKey?: string) => {
      await hydrateSecureState()
      updateWalletKey(walletKey)
      dispatch({ type: BCDispatchAction.SUCCESSFUL_AUTH })
    },
    [hydrateSecureState, updateWalletKey, dispatch]
  )

  return {
    // Actions
    updateTokens,
    saveRegistration,
    clearRegistration,
    updateUserInfo,
    updateDeviceCodes,
    clearDeviceCodes,
    clearAuthorizationRequest,
    updateCardProcess,
    updateUserMetadata,
    updateResidentialAddressDraft,
    updateVerified,
    updateWalletKey,
    updateAccountFlags,
    clearAccountFlags,
    updateVerificationRequest,
    updateVerificationOptions,
    continueVerificationProcess,
    addEvidenceType,
    updateEvidenceMetadata,
    updateEvidenceDocumentNumber,
    removeEvidenceByType,
    removeIncompleteEvidence,
    truncateEvidence,
    removeAbandonedEvidence,
    clearAdditionalEvidence,
    updateSavedService,
    handleSuccessfulAuth,
    // Hydration & clearing
    hydrateSecureState,
    clearSecureState,
    logout,
    deleteSecureData,
    deleteVerificationData,
    deleteScannedCardData: deleteCardInfo,
  }
}

/**
 * Hydrate the card process based on evidence data and the authorization request.
 * @param authRequest Authorization request to check for existing card process
 * @param evidenceData Array of evidence metadata to analyze
 * @returns The hydrated card process, or undefined if it cannot be determined
 */
function hydrateCardProcess(
  authRequest: NativeAuthorizationRequest | null,
  evidenceData: EvidenceMetadata[]
): BCSCCardProcess | undefined {
  // If there's no authorization request, we can't determine the card process
  if (!authRequest) {
    return
  }

  // If cardProcess is already set in the authRequest, use that
  if (authRequest.cardProcess) {
    return authRequest.cardProcess
  }

  // If there's no deviceCode and there is evidence data, assume NonBCSC process
  if (!authRequest.deviceCode && evidenceData.length > 0) {
    return BCSCCardProcess.NonBCSC
  }
}

export default useSecureActions
