import { createVerifiedCredential } from '@/bcsc-theme/utils/bcsc-credential'
import { BCSCCardProcess, getAccount, isAccountRegistered, setCredential } from 'react-native-bcsc-core'

/**
 * Writes the verified credential record (v3 format) to native secure storage, where every unlock reads it.
 *
 * @param cardProcess - The identification process the user went through; unknown is recorded as a non-BCSC card.
 * @throws When there is no account, the account has no registration, or the native write fails.
 */
export const writeVerifiedCredentialRecord = async (cardProcess: BCSCCardProcess | undefined): Promise<void> => {
  const account = await getAccount()
  if (!account) {
    throw new Error('Cannot complete verification: no account found')
  }
  if (!isAccountRegistered(account)) {
    throw new Error('Cannot complete verification: the account has no registration')
  }

  await setCredential(createVerifiedCredential(account.issuer, account.clientID, cardProcess))
}
