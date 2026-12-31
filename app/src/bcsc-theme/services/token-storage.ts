import { throwNativeBcscError } from '@/bcsc-theme/utils/native-error-map'
import { deleteToken, TokenType } from 'react-native-bcsc-core'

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
