import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import type { MediaFormat, MediaKind } from '@/bcsc-theme/utils/media-format'
import { sniffMediaFormat } from '@/bcsc-theme/utils/media-format'
import { withSigningKeyRecovery } from '@/bcsc-theme/utils/signing-key-recovery'
import { EVIDENCE_UPLOAD_TIMEOUT_MS, VerificationRequestStatus, VIDEO_MP4_MIME_TYPE } from '@/constants'
import { cancelVerificationReminders } from '@/services/notifications/verificationReminders'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import type { BarcodePayload, RegisteredNativeAccount } from 'react-native-bcsc-core'
import { createPreVerificationJWT, EvidenceType } from 'react-native-bcsc-core'
import BCSCApiClient from '../client'
import { withAccount } from './withAccountGuard'

// The evidence server answers a rejected photo or video upload with a JSON error body. An Accept header naming
// only the media type leaves it no way to send that body, so it answers a bare 500 and the real status and
// message are lost (#4763). A successful upload returns no body, so this does not change it.
const EVIDENCE_BINARY_UPLOAD_ACCEPT = 'application/json, */*'

export interface VerificationPrompt {
  id: number
  prompt: string
}

export interface VerificationPromptUploadPayload {
  id: number
  prompted_at: number // this provides the index/ order in which the prompt was given. 0 is the first prompt, 1 is the second prompt show ect.
}
export interface VerificationResponseData {
  id: string
  sha256: string
  prompts: VerificationPrompt[]
}

export interface SendVerificationPayload {
  upload_uris: string[]
  sha256: string
}

export interface VerificationStatusResponseData {
  id: string
  status: VerificationRequestStatus
  status_message?: string
  avg_turnaround_time_message?: string
}

export interface VerificationSubmitResponseData extends VerificationStatusResponseData {
  expiry_extended_by?: number
}

export interface VerificationPhotoUploadPayload {
  label: string
  content_type: string
  content_length: number
  date: number
  sha256: string // hashed copy of the photo
  filename?: string
}

export interface VerificationVideoUploadPayload {
  content_type: string
  content_length: number
  date: number // epoch timestamp in seconds
  sha256: string // hashed copy of the video
  duration: number // video duration in seconds
  prompts: VerificationPromptUploadPayload[]
  filename?: string
}

export interface UploadEvidenceResponseData {
  label: string
  upload_uri: string
}

export interface EvidenceMetadataResponseData {
  processes: {
    process: 'IDIM L3 Remote Non-BCSC Identity Verification' | 'IDIM L3 Remote Non-photo BCSC Identity Verification'
    evidence_types: EvidenceType[]
  }[]
}
export interface EvidenceMetadataPayload {
  type?: string
  number?: string
  images: VerificationPhotoUploadPayload[]
  barcodes?: BarcodePayload[]
}

const useEvidenceApi = (apiClient: BCSCApiClient) => {
  const [store] = useStore<BCState>()
  const { updateDeviceCodes, saveRegistration } = useSecureActions()

  /**
   * A terminal `status` means the session is over, so any pending "verify by ..." reminders are
   * cleared. (Completion is also caught when the device_code is exchanged for tokens; this just
   * clears them sooner, and covers an agent-cancelled video.)
   *
   * Returns whether the status was terminal.
   */
  const cancelRemindersOnTerminalStatus = useCallback(
    async (data: VerificationStatusResponseData): Promise<boolean> => {
      if (data.status !== VerificationRequestStatus.VERIFIED && data.status !== VerificationRequestStatus.CANCELLED) {
        return false
      }
      // doesn't throw
      await cancelVerificationReminders(apiClient?.logger)
      return true
    },
    [apiClient?.logger]
  )

  /**
   * Applies the server's video-submission deadline extension.
   *
   * `expiry_extended_by` is a delta in seconds added to the EXISTING deadline, pinned to end-of-day
   * local, and only ever pushed later — a stale/shorter value can never cut an in-progress session
   * short. With no existing expiry there is nothing to extend. It rides only on the evidence-submit
   * PUT, never on the status GET, so repeated status polls cannot compound the deadline.
   *
   * Mirrors ias-ios PreBackcheckVideoChecks / `dateBeforeMidnightWithSeconds` and ias-android
   * DocumentUploadViewModel. Note both name their local variable `expiresIn`, but the wire field is
   * `expiry_extended_by` — it is NOT the OAuth `expires_in` seconds-from-now convention.
   */
  const applyExpiryExtension = useCallback(
    async (data: VerificationSubmitResponseData) => {
      const seconds = data.expiry_extended_by
      if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
        return
      }
      const currentExpiry = store.bcscSecure.deviceCodeExpiresAt
      if (!currentExpiry) {
        return
      }
      const extendedExpiry = new Date(currentExpiry.getTime() + seconds * 1000)
      extendedExpiry.setHours(23, 59, 59, 0)
      if (extendedExpiry.getTime() <= currentExpiry.getTime()) {
        return
      }
      // Best-effort: persisting the extended expiry (and the reminder reschedule it triggers) must not
      // fail the verification response it rode in on.
      try {
        await updateDeviceCodes({ deviceCodeExpiresAt: extendedExpiry })
      } catch (error) {
        apiClient.logger.warn('[applyExpiryExtension] Failed to persist extended expiry', {
          error,
        })
      }
    },
    [apiClient?.logger, store.bcscSecure.deviceCodeExpiresAt, updateDeviceCodes]
  )

  const _getDeviceCode = useCallback(() => {
    const code = store.bcscSecure.deviceCode
    if (!code) {
      throw new Error('Device code is missing. Re install the app and setup try again.')
    }

    // Intentionally NOT pre-checking expiry here: a client-side throw bypasses the axios interceptor,
    // and callers that catch+log would silently drop it. Instead let an expired/superseded device_code
    // 401 so the centralized verificationSessionExpiredErrorPolicy routes to the restart modal; the
    // startup system check covers the relaunch case. See issue #4050.
    return code
  }, [store.bcscSecure.deviceCode])

  /** Signs the pre-verification JWT, replacing the signing key once when the device has lost it (#5189). */
  const _createPreVerificationJWT = useCallback(
    (account: RegisteredNativeAccount) =>
      withSigningKeyRecovery(() => createPreVerificationJWT(_getDeviceCode(), account.clientID), {
        apiClient,
        account,
        saveRegistration,
      }),
    [_getDeviceCode, apiClient, saveRegistration]
  )

  const getEvidenceMetadata = useCallback(async (): Promise<EvidenceMetadataResponseData> => {
    const { data } = await apiClient.get<EvidenceMetadataResponseData>(`${apiClient.endpoints.evidence}/metadata`, {
      // Evidence endpoints do not require a full access token
      skipBearerAuth: true,
    })
    return data
  }, [apiClient])

  // This needs ot be called for the process to start
  const createVerificationRequest = useCallback(async (): Promise<VerificationResponseData> => {
    return withAccount(async (account) => {
      const token = await _createPreVerificationJWT(account)
      const { data } = await apiClient.post<VerificationResponseData>(
        `${apiClient.endpoints.evidence}/v1/verifications`,
        null,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          // Evidence endpoints do not require a full access token
          skipBearerAuth: true,
        }
      )
      return data
    })
  }, [_createPreVerificationJWT, apiClient])

  const uploadPhotoEvidenceMetadata = useCallback(
    async (payload: VerificationPhotoUploadPayload, mediaFormat?: MediaFormat): Promise<UploadEvidenceResponseData> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.post<UploadEvidenceResponseData>(
          `${apiClient.endpoints.evidence}/v1/photos`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            uploadLogContext: {
              media_kind: 'image',
              media_stage: 'metadata',
              media_bytes: payload.content_length,
              ...(mediaFormat && { media_format: mediaFormat }),
            },
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )
  const uploadVideoEvidenceMetadata = useCallback(
    async (payload: VerificationVideoUploadPayload, mediaFormat?: MediaFormat): Promise<UploadEvidenceResponseData> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.post<UploadEvidenceResponseData>(
          `${apiClient.endpoints.evidence}/v1/videos`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            uploadLogContext: {
              media_kind: 'video',
              media_stage: 'metadata',
              media_bytes: payload.content_length,
              ...(mediaFormat && { media_format: mediaFormat }),
            },
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  /**
   * Submits the uploaded evidence for review.
   * @param verificationRequestId - The ID of the verification request to submit.
   * @param payload - The upload URIs and the sha256 the recording was issued against.
   * @returns Promise resolving to the verification submit response data.
   */
  const sendVerificationRequest = useCallback(
    async (
      verificationRequestId: string,
      payload: SendVerificationPayload
    ): Promise<VerificationSubmitResponseData> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.put<VerificationSubmitResponseData>(
          `${apiClient.endpoints.evidence}/v1/verifications/${verificationRequestId}`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            // Note: Errors handled in `useEvidenceService`
            skipOnErrorHandler: true,
          }
        )
        const isTerminal = await cancelRemindersOnTerminalStatus(data)
        if (!isTerminal) {
          await applyExpiryExtension(data)
        }
        return data
      })
    },
    [_createPreVerificationJWT, apiClient, applyExpiryExtension, cancelRemindersOnTerminalStatus]
  )

  const getVerificationRequestPrompts = useCallback(
    async (verificationRequestId: string): Promise<VerificationResponseData> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.get<VerificationResponseData>(
          `${apiClient.endpoints.evidence}/v1/verifications/${verificationRequestId}/prompts`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            // IAS writes replacement prompts on this GET, so it behaves like a submit
            holdBackgroundTime: true,
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  /**
   * Fetches the status of a verification request by its ID.
   * @param verificationRequestId - The ID of the verification request to check.
   * @returns Promise resolving to the verification status response data.
   */
  const getVerificationRequestStatus = useCallback(
    async (verificationRequestId: string): Promise<VerificationStatusResponseData> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.get<VerificationStatusResponseData>(
          `${apiClient.endpoints.evidence}/v1/verifications/${verificationRequestId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            // Note: Errors handled in `useEvidenceService`
            skipOnErrorHandler: true,
          }
        )
        await cancelRemindersOnTerminalStatus(data)
        return data
      })
    },
    [_createPreVerificationJWT, apiClient, cancelRemindersOnTerminalStatus]
  )

  // This is only valid once sendVerificationRequest has been called
  // meaning the user has uploaded their photo, video and document evidence
  // In the mean time the ID is 'held' for the time being and discarded if the user backs out
  const cancelVerificationRequest = useCallback(
    async (verificationRequestId: string): Promise<any> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.delete<any>(
          `${apiClient.endpoints.evidence}/v1/verifications/${verificationRequestId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            // Note: Errors handled by callers (`useEvidenceService`, `useRestartVerification`); 404 is expected
            skipOnErrorHandler: true,
            suppressStatusCodeLogs: [404],
          }
        )

        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  const createEmailVerification = useCallback(
    async (email: string): Promise<any> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.post<any>(
          `${apiClient.endpoints.evidence}/v1/emails`,
          { email_address: email },
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  const sendEmailVerificationCode = useCallback(
    async (code: string, emailAddressId: string): Promise<void> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.put<void>(
          `${apiClient.endpoints.evidence}/v1/emails/${emailAddressId}`,
          {
            verification_code: code,
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  const uploadPhotoEvidenceBinary = useCallback(
    async (url: string, binaryData: Buffer, mediaKind: Extract<MediaKind, 'image' | 'document'>): Promise<any> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const mediaFormat = sniffMediaFormat(binaryData)
        const { data } = await apiClient.put<any>(url, binaryData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'image/jpeg',
            Accept: EVIDENCE_BINARY_UPLOAD_ACCEPT,
          },
          skipBearerAuth: true,
          timeout: EVIDENCE_UPLOAD_TIMEOUT_MS,
          uploadLogContext: {
            media_kind: mediaKind,
            media_stage: 'binary',
            media_bytes: binaryData.byteLength,
            ...(mediaFormat && { media_format: mediaFormat }),
          },
        })
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  const uploadVideoEvidenceBinary = useCallback(
    async (url: string, binaryData: Buffer): Promise<any> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const mediaFormat = sniffMediaFormat(binaryData)
        const { data } = await apiClient.put<any>(url, binaryData, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': VIDEO_MP4_MIME_TYPE,
            Accept: EVIDENCE_BINARY_UPLOAD_ACCEPT,
          },
          skipBearerAuth: true,
          timeout: EVIDENCE_UPLOAD_TIMEOUT_MS,
          uploadLogContext: {
            media_kind: 'video',
            media_stage: 'binary',
            media_bytes: binaryData.byteLength,
            ...(mediaFormat && { media_format: mediaFormat }),
          },
        })
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  const sendEvidenceMetadata = useCallback(
    async (payload: EvidenceMetadataPayload): Promise<UploadEvidenceResponseData[]> => {
      return withAccount(async (account) => {
        const token = await _createPreVerificationJWT(account)
        const { data } = await apiClient.post<UploadEvidenceResponseData[]>(
          `${apiClient.endpoints.evidence}/v1/documents`,
          payload,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            skipBearerAuth: true,
            uploadLogContext: {
              media_kind: 'document',
              media_stage: 'metadata',
              // Multiple images per request — no single honest media_format value, so it's omitted.
              media_bytes: payload.images.reduce((sum, image) => sum + image.content_length, 0),
            },
          }
        )
        return data
      })
    },
    [_createPreVerificationJWT, apiClient]
  )

  return useMemo(
    () => ({
      createVerificationRequest,
      uploadPhotoEvidenceMetadata,
      uploadVideoEvidenceMetadata,
      uploadPhotoEvidenceBinary,
      uploadVideoEvidenceBinary,
      sendVerificationRequest,
      getVerificationRequestStatus,
      cancelVerificationRequest,
      getVerificationRequestPrompts,
      createEmailVerification,
      sendEmailVerificationCode,
      sendEvidenceMetadata,
      getEvidenceMetadata,
    }),
    [
      createVerificationRequest,
      uploadPhotoEvidenceMetadata,
      uploadVideoEvidenceMetadata,
      uploadPhotoEvidenceBinary,
      uploadVideoEvidenceBinary,
      sendVerificationRequest,
      getVerificationRequestStatus,
      cancelVerificationRequest,
      getVerificationRequestPrompts,
      createEmailVerification,
      sendEmailVerificationCode,
      sendEvidenceMetadata,
      getEvidenceMetadata,
    ]
  )
}

export default useEvidenceApi
