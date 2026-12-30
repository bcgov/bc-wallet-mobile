import { deleteToken, TokenType } from 'react-native-bcsc-core'

/**
 * Deletes the refresh and access tokens from native secure storage. Run it before the registration is
 * cleared: iOS stores every token under the registration's client ID, and could not find them afterwards.
 *
 * @throws The native rejection when a token cannot be deleted
 */
export const deleteSessionTokens = async (): Promise<void> => {
  await Promise.all([deleteToken(TokenType.Access), deleteToken(TokenType.Refresh)])
}
