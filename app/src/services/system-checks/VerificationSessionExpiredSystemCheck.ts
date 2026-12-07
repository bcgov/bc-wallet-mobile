import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { isAppError, isAxiosAppError } from '@/errors/appError'
import { AppEventCode } from '@/events/appEventCode'
import { getAuthorizationRequest } from 'react-native-bcsc-core'
import { SystemCheckNavigation, SystemCheckStrategy, SystemCheckUtils } from './system-checks'

/**
 * Checks whether IAS has ended an in-progress identity verification session.
 *
 * During verification the app holds a short-lived `device_code`, and keeps a copy of its deadline. IAS can move
 * its own deadline later without telling the app: approving the request gives the device a new window to
 * collect its tokens. So a lapsed copy is confirmed with IAS through a request that authenticates with the
 * device code, and only IAS's refusal fails the check. The modal it routes to resets the app.
 *
 * @see `VerificationSessionExpired.tsx` for the modal displayed on failure.
 */
export class VerificationSessionExpiredSystemCheck implements SystemCheckStrategy {
  private readonly getDeviceCodeExpiry: () => Promise<Date | null>
  private readonly requestWithDeviceCode: (() => Promise<unknown>) | undefined
  private readonly isDeviceVerifiedByIas: () => boolean
  private readonly navigation: SystemCheckNavigation
  private readonly utils: SystemCheckUtils
  private readonly now: Date

  /**
   * @param getDeviceCodeExpiry - Resolves the pending device_code's expiry, or null when there is no pending code.
   * @param requestWithDeviceCode - A request that authenticates with the device_code, which IAS answers with a 401
   * once it no longer accepts the code; undefined when there is none, so a lapsed copy of the deadline stands.
   * @param isDeviceVerifiedByIas - Whether IAS has issued this device its tokens, read once IAS answers: a code
   * exchanged for them while the request was in flight is refused too, but that session ended in success.
   * @param navigation - Navigation used to route to the expired-session modal on failure.
   * @param utils - Shared system-check utilities (logger, dispatch, translation).
   * @param now - Current time (injectable for testing).
   */
  constructor(
    getDeviceCodeExpiry: () => Promise<Date | null>,
    requestWithDeviceCode: (() => Promise<unknown>) | undefined,
    isDeviceVerifiedByIas: () => boolean,
    navigation: SystemCheckNavigation,
    utils: SystemCheckUtils,
    now: Date = new Date()
  ) {
    this.getDeviceCodeExpiry = getDeviceCodeExpiry
    this.requestWithDeviceCode = requestWithDeviceCode
    this.isDeviceVerifiedByIas = isDeviceVerifiedByIas
    this.navigation = navigation
    this.utils = utils
    this.now = now
  }

  /**
   * Runs the check to verify the in-progress verification session has not expired.
   *
   * @returns - true if the session is valid or not applicable, false if expired.
   */
  async runCheck(): Promise<boolean> {
    try {
      const expiry = await this.getDeviceCodeExpiry()

      // No pending device_code means there is no in-progress session to expire.
      if (!expiry) {
        return true
      }

      const lapsed = expiry.getTime() <= this.now.getTime()
      const expired = lapsed && (await this.isRefusedByIas()) && !this.isDeviceVerifiedByIas()

      this.utils.logger.info('VerificationSessionExpiredSystemCheck', {
        deviceCodeExpiresAt: expiry.toISOString(),
        now: this.now.toISOString(),
        lapsed,
        expired,
      })

      return !expired
    } catch (error) {
      // Non-blocking: a native-storage read failure must not reject runSystemChecks' Promise.all,
      // which would skip the other checks in this scope. Treat the session as valid.
      this.utils.logger.warn(
        '[VerificationSessionExpiredSystemCheck] Failed to read device_code expiry; treating session as valid',
        { error }
      )
      return true
    }
  }

  /**
   * Whether IAS refuses the device_code. With no request to ask with, the lapsed copy stands. A 401 blamed on the
   * device clock is not a refusal, and neither is no answer: the next mount asks again.
   */
  private async isRefusedByIas(): Promise<boolean> {
    if (!this.requestWithDeviceCode) {
      return true
    }

    try {
      await this.requestWithDeviceCode()
      return false
    } catch (error) {
      return isAxiosAppError(error, 401) && !isAppError(error, AppEventCode.CLOCK_SKEW_ERROR)
    }
  }

  /**
   * Handles failure by routing to the verification session expired modal.
   */
  onFail() {
    this.utils.logger.warn(
      '[VerificationSessionExpiredSystemCheck] Verification session (device_code) expired, routing to restart'
    )
    return this.navigation.navigate(BCSCModals.VerificationSessionExpired)
  }
}

/**
 * Reads the pending verification session's `device_code` expiry from native storage.
 *
 * Returns null when there is no pending `device_code` (i.e. no in-progress verification); otherwise the
 * expiry as a Date (native persists it as a Unix-seconds timestamp).
 *
 * @returns The pending device_code expiry, or null when none is pending.
 */
export async function getPendingDeviceCodeExpiry(): Promise<Date | null> {
  const authRequest = await getAuthorizationRequest()
  if (!authRequest?.deviceCode || !authRequest.expiry) {
    return null
  }
  return new Date(authRequest.expiry * 1000)
}
