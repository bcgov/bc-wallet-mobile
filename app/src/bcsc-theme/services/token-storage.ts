import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import type { BifoldLogger } from '@bifold/core'
// eslint-disable-next-line no-restricted-imports -- the one owner: the refresh and access tokens are read, saved and deleted here only
import { deleteToken, getToken, getTokenWithDiagnostics, setToken, TokenType } from 'react-native-bcsc-core'

/**
 * Reads the refresh token from native secure storage.
 *
 * @returns The token, or undefined when none is stored
 * @throws The native rejection when the token cannot be read
 */
export const readRefreshToken = async (): Promise<string | undefined> => {
  const stored = await getToken(TokenType.Refresh)
  return stored?.token
}

/**
 * Reads the refresh token from native secure storage and, when there is none, why.
 *
 * @returns The token, or undefined with the native reason, when native code gave one
 * @throws The native rejection when the token cannot be read
 */
export const readRefreshTokenWithDiagnostic = async (): Promise<{ refreshToken?: string; diagnostic?: string }> => {
  const { token, diagnostic } = await getTokenWithDiagnostics(TokenType.Refresh)
  return { refreshToken: token?.token, diagnostic }
}

/**
 * Saves the refresh and access tokens to native secure storage. One left out keeps its stored value.
 *
 * @param tokens - The tokens to save.
 * @param logger - Logs the outcome, never a token.
 * @throws AppError: the mapped native failure, e.g. TOKEN_SAVE_FAILED
 */
export const saveSessionTokens = async (
  tokens: { refreshToken?: string; accessToken?: string },
  logger: BifoldLogger
): Promise<void> => {
  try {
    const writes: Promise<boolean>[] = []

    if (tokens.refreshToken) {
      logger.info('Persisting refresh token')
      writes.push(setToken(TokenType.Refresh, tokens.refreshToken))
    }

    if (tokens.accessToken) {
      logger.info('Persisting access token')
      writes.push(setToken(TokenType.Access, tokens.accessToken))
    }

    await Promise.all(writes)
    logger.info('Tokens persisted to native storage successfully')
  } catch (error) {
    logger.error('Failed to persist tokens:', error as Error)
    throwNativeBcscError(error)
  }
}

/**
 * Deletes the refresh and access tokens from native secure storage. Run it before the registration is
 * cleared: iOS stores every token under the registration's client ID, and could not find them afterwards.
 *
 * @throws AppError: the mapped native failure, e.g. TOKEN_DELETE_FAILED
 */
export const deleteSessionTokens = async (): Promise<void> => {
  try {
    await Promise.all([deleteToken(TokenType.Access), deleteToken(TokenType.Refresh)])
  } catch (error) {
    throwNativeBcscError(error)
  }
}
