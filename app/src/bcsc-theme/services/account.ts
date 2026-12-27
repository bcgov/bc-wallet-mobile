import { SecurityMethod, toNativeSecurityMethod } from '@/bcsc-theme/state/app-security/security-method'
import type { AccountSecurityMethod, NativeAccount } from 'react-native-bcsc-core'
// eslint-disable-next-line no-restricted-imports -- the one owner of the stored account: reads and writes go through here
import { getAccount, setAccount } from 'react-native-bcsc-core'

/**
 * Reads the account saved on this device.
 *
 * @returns The account, or null when the device has no readable account.
 * @throws The native rejection, unchanged.
 */
export const readAccount = (): Promise<NativeAccount | null> => getAccount()

/**
 * Creates the account unless one exists. It never sends a client ID: the device gets one when it registers.
 *
 * @param account - The issuer, and `getSecurityMethod`, which is called only when there is no account and
 *   after the read, because working out the method can fail on devices that cannot check device authentication.
 * @returns true when it created the account, false when one already existed.
 * @throws The native rejection, unchanged. Nothing is saved when the read or `getSecurityMethod` fails.
 */
export const createAccountIfMissing = async (account: {
  issuer: string
  getSecurityMethod: () => SecurityMethod | Promise<SecurityMethod>
}): Promise<boolean> => {
  if (await getAccount()) {
    return false
  }

  const securityMethod = toNativeSecurityMethod(await account.getSecurityMethod())
  await setAccount({ issuer: account.issuer, securityMethod })

  return true
}

/**
 * Saves a nickname the server accepted. Sends the whole field set rather than merging into the stored
 * account: Android prefers a stored `displayName` over `nickname`, so a merge would drop the rename.
 *
 * @throws The native rejection, unchanged.
 */
export const saveAccountNickname = (account: {
  issuer: string
  securityMethod: AccountSecurityMethod
  nickname: string
}): Promise<void> =>
  setAccount({
    issuer: account.issuer,
    securityMethod: account.securityMethod,
    nickname: account.nickname,
    didPostNicknameToServer: true,
  })
