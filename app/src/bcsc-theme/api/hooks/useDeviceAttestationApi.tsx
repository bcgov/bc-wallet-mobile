import { isAxiosAppError } from '@/errors/appError'
import { useCallback, useMemo } from 'react'
import uuid from 'react-native-uuid'
import BCSCApiClient from '../client'

export interface VerifyAttestationPayload {
  client_id: string
  device_code: string // Current devices device_code
  attestation: string // JWT assertion collected from previously registered device
  client_assertion: string // JWT assertion signed by the pending/ current device
}

// Assertion type is hardcoded
const assertionType = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

const useDeviceAttestationApi = (apiClient: BCSCApiClient | null) => {
  /**
   * Verifies device attestation by submitting attestation data to the API
   *
   * @see `https://citz-cdt.atlassian.net/wiki/spaces/BMS/pages/301576047/Self+Setup+Interaction+Design#Device-Attestation-API
   * @param {VerifyAttestationPayload} data - The attestation data containing client credentials and JWT assertions
   * @returns {Promise<boolean>} Returns true if attestation is verified (status 201), false otherwise
   *                             Response Codes:
   *                              201: Attestation request is verified
   *                              400: Bad Request for an unsuccesful response, most likely the payload is malformed
   *                              401: Unauthorized, most likely an issue with the tokens
   *                              429: Too many requests made; response contains a Retry-After header
   * @throws {Error} When BCSC client is not ready
   */
  const verifyAttestation = useCallback(
    async (data: VerifyAttestationPayload) => {
      if (!apiClient) {
        throw new Error('BCSC client not ready for Device Attestation!')
      }

      const requestData = {
        client_id: data.client_id,
        device_code: data.device_code,
        attestation: data.attestation,
        client_assertion_type: assertionType,
        client_assertion: data.client_assertion,
      }

      const response = await apiClient.post(apiClient.endpoints.attestation, requestData, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        skipBearerAuth: true,
      })

      if (response.status == 201) {
        return true
      }

      return false
    },
    [apiClient]
  )

  /**
   * Checks the status of a device attestation request
   *
   * @see `https://citz-cdt.atlassian.net/wiki/spaces/BMS/pages/301576047/Self+Setup+Interaction+Design#Device-Attestation-API
   * @param {string} jwtID - The JWT identifier to check attestation status for
   * @returns {Promise<boolean | undefined>} Returns status of the attestation request for a given jwtID.
   *                                         True is returned if attestation is complete false if response code of 401, 404 or others are returned.
   *                                         Response Codes:
   *                                            200/201: the attestation request has been consumed and is valid
   *                                            401: the request is unauthorized, most likely an issue with the tokens
   *                                            404: the attestation has yet to be consumed/ processed by `verifyAttestation`
   *
   * @throws {Error} When BCSC client is not ready
   */
  const checkAttestationStatus = useCallback(
    async (jwtID: string): Promise<boolean | undefined> => {
      if (!apiClient) {
        throw new Error('BCSC client not ready for Device Attestation!')
      }

      const response = await apiClient.get(`${apiClient.endpoints.attestation}/${jwtID}`, {
        suppressStatusCodeLogs: [400, 404],
      })

      // Any 2xx response means the attestation has been consumed and is valid.
      if (response.status >= 200 && response.status < 300) {
        return true
      }

      return false
    },
    [apiClient]
  )

  /**
   * Checks whether this device's mobile card is active (not suspended or deactivated) and so can approve
   * an account transfer. Polls the status endpoint with an unused JTI: IAS answers 400 when the
   * device credential is not ACTIVATED and 404 otherwise. Has no side effects on the server.
   * Skips the global error handler: the caller treats this as advisory and owns every failure.
   *
   * @returns {Promise<boolean>} false when IAS reports the mobile card is not active
   * @throws {AppError} for any response other than 400 or 404
   */
  const isDeviceActive = useCallback(async (): Promise<boolean> => {
    if (!apiClient) {
      throw new Error('BCSC client not ready for Device Attestation!')
    }

    try {
      await apiClient.get(`${apiClient.endpoints.attestation}/${uuid.v4().toString()}`, {
        suppressStatusCodeLogs: [400, 404],
        skipOnErrorHandler: true,
      })
      return true
    } catch (error) {
      if (isAxiosAppError(error, 404)) {
        return true
      }
      if (isAxiosAppError(error, 400)) {
        return false
      }
      throw error
    }
  }, [apiClient])

  return useMemo(
    () => ({
      verifyAttestation,
      checkAttestationStatus,
      isDeviceActive,
    }),
    [verifyAttestation, checkAttestationStatus, isDeviceActive]
  )
}

export default useDeviceAttestationApi
