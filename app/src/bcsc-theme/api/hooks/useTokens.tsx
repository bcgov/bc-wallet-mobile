import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useVerificationReminders } from '@/bcsc-theme/hooks/useVerificationReminders'
import { getIdTokenMetadata } from '@/bcsc-theme/utils/id-token'
import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import { createDeviceCodeRequestBody } from '@/bcsc-theme/utils/token-request-bodies'
import { useCallback, useMemo } from 'react'
import BCSCApiClient from '../client'
import { withAccount } from './withAccountGuard'

export interface IdTokenMetadataConfig {
  refreshCache: boolean
}

export interface DeviceTokenPayload {
  client_id: string
  device_code: string
  client_assertion: string
}
export interface TokenResponse {
  access_token: string
  expires_in: number
  id_token: string
  refresh_token: string
  scope: string
  token_type: string
}

export type TokenApi = ReturnType<typeof useTokenApi>

const useTokenApi = (apiClient: BCSCApiClient) => {
  const { updateTokens } = useSecureActions()
  const { cancelVerificationReminders } = useVerificationReminders()
  const deviceToken = useCallback(
    async (payload: DeviceTokenPayload) => {
      const { data } = await apiClient.post<TokenResponse>(
        apiClient.endpoints.token,
        {
          device_code: payload.device_code,
          client_id: payload.client_id,
          client_assertion: payload.client_assertion,
          client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        },
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          skipBearerAuth: true,
        }
      )

      return data
    },
    [apiClient]
  )

  const checkDeviceCodeStatus = useCallback(
    async (deviceCode: string, confirmationCode: string) => {
      return withAccount<TokenResponse>(async (account) => {
        const body = await createDeviceCodeRequestBody({
          issuer: account.issuer,
          clientId: account.clientID,
          deviceCode,
          confirmationCode,
        }).catch((error) => throwNativeBcscError(error))

        const { data } = await apiClient.post<TokenResponse>(apiClient.endpoints.token, body, {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          skipBearerAuth: true,
        })

        try {
          apiClient.tokens = data
          await updateTokens({ refreshToken: data.refresh_token, accessToken: data.access_token })
        } catch (error) {
          // updateTokens → persistTokens already maps native rejections to a distinct AppError; re-throw as-is.
          apiClient.logger.error(`[checkDeviceCodeStatus] Failed to update tokens`, error as Error)
          throw error
        }

        // doesn't throw
        await cancelVerificationReminders()

        return apiClient.tokens!
      })
    },
    [apiClient, updateTokens, cancelVerificationReminders]
  )

  /**
   * Get cached ID token metadata.
   * If refreshCache is true, it will fetch new tokens using the refresh token before extracting metadata.
   *
   * @param config - `refreshCache` refreshes the token cache first.
   * @returns The ID token metadata.
   */
  const getCachedIdTokenMetadata = useCallback(
    async (config: IdTokenMetadataConfig) => {
      // Ensure the in-memory token cache is populated, rebuilding it from secure
      // storage if startup hydration left it empty (e.g. a transient network
      // failure during the startup refresh). Only a genuinely missing refresh
      // token throws TOKEN_NULL.
      const cacheWasEmpty = !apiClient.tokens
      let tokens = await apiClient.recoverTokens()

      // A freshly recovered cache already holds newly-fetched tokens, so only pay
      // for an extra refresh when the caller wants the latest and we had a cache.
      if (config.refreshCache && !cacheWasEmpty) {
        // Fetch new tokens to ensure we have the latest ID token
        tokens = await apiClient.getTokensForRefreshToken(tokens.refresh_token)
      }

      const jwk = await apiClient.fetchJwk()
      return getIdTokenMetadata(tokens.id_token, jwk, apiClient.logger)
    },
    [apiClient]
  )

  return useMemo(
    () => ({
      checkDeviceCodeStatus,
      deviceToken,
      getCachedIdTokenMetadata,
    }),
    [checkDeviceCodeStatus, getCachedIdTokenMetadata, deviceToken]
  )
}

export default useTokenApi
