import {
  cancelVerificationReminders as cancelReminders,
  scheduleVerificationReminders as scheduleReminders,
} from '@/services/notifications/verificationReminders'
import { TOKENS, useServices } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * The only way to schedule or cancel the "verify by" reminder notifications. Scheduling replaces any pending
 * reminders on a best-effort basis. Neither promise rejects: notification failures are logged and swallowed.
 */
export const useVerificationReminders = () => {
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { t } = useTranslation()

  // Not async, so a date formatting error throws to the caller instead of becoming an unhandled rejection
  const scheduleVerificationReminders = useCallback(
    (deadline: Date): Promise<void> => {
      const date = deadline.toLocaleString(t('BCSC.LocaleStringFormat'), {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })

      return scheduleReminders(
        deadline,
        { title: t('BCSC.VerificationReminder.Title'), body: t('BCSC.VerificationReminder.Body', { date }) },
        logger
      )
    },
    [logger, t]
  )

  const cancelVerificationReminders = useCallback(() => cancelReminders(logger), [logger])

  return useMemo(
    () => ({ scheduleVerificationReminders, cancelVerificationReminders }),
    [scheduleVerificationReminders, cancelVerificationReminders]
  )
}
