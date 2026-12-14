import {
  removeAuthorizationRequestFields,
  saveAuthorizationRequestFields,
} from '@/bcsc-theme/services/authorization-request'
import { scheduleVerificationReminders } from '@/services/notifications/verificationReminders'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { NativeAuthorizationRequest } from 'react-native-bcsc-core'
import { DeviceCodes, selectDeviceCodes } from './selectors'

/**
 * The device authorization codes for an unfinished verification, and the only way to save or clear them.
 *
 * A save or a clear changes what this hook returns at once, then waits for native storage and rejects if
 * that write fails: the next unlock reads the codes from there, so the caller has to hear about it. Saving
 * a new deadline also reschedules the "verify by" reminders.
 *
 * @returns The saved codes (each undefined when none is saved), `updateDeviceCodes` to save any of them,
 *   and `clearDeviceCodes` to remove all three.
 */
export const useDeviceCodes = () => {
  const [store, dispatch] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { t } = useTranslation()
  const { deviceCode, userCode, deviceCodeExpiresAt } = selectDeviceCodes(store)

  const updateDeviceCodes = useCallback(
    async (codes: DeviceCodes) => {
      if (codes.deviceCode !== undefined) {
        dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE, payload: [codes.deviceCode] })
      }
      if (codes.userCode !== undefined) {
        dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_CODE, payload: [codes.userCode] })
      }
      if (codes.deviceCodeExpiresAt !== undefined) {
        dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT, payload: [codes.deviceCodeExpiresAt] })
      }

      // Unlock reads the codes back from the authorization request, which keeps the deadline in seconds
      const fields: Partial<NativeAuthorizationRequest> = {}
      if (codes.deviceCode) {
        fields.deviceCode = codes.deviceCode
      }
      if (codes.userCode) {
        fields.userCode = codes.userCode
      }
      if (codes.deviceCodeExpiresAt) {
        fields.expiry = Math.floor(codes.deviceCodeExpiresAt.getTime() / 1000)
      }
      if (Object.keys(fields).length > 0) {
        await saveAuthorizationRequestFields(fields, logger)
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
    [dispatch, logger, t]
  )

  // Used when the user abandons a flow that issued a device code (e.g. backing out of a device transfer), so a
  // later verification doesn't silently reuse an authorization with no identity attached
  const clearDeviceCodes = useCallback(async () => {
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE, payload: [] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_USER_CODE, payload: [] })
    dispatch({ type: BCDispatchAction.UPDATE_SECURE_DEVICE_CODE_EXPIRES_AT, payload: [] })
    await removeAuthorizationRequestFields(['deviceCode', 'userCode', 'expiry'], logger)
  }, [dispatch, logger])

  return useMemo(
    () => ({ deviceCode, userCode, deviceCodeExpiresAt, updateDeviceCodes, clearDeviceCodes }),
    [deviceCode, userCode, deviceCodeExpiresAt, updateDeviceCodes, clearDeviceCodes]
  )
}
