import { BCState } from '@/store'

/**
 * Selects whether the user chose to receive push notifications.
 */
export const selectPushNotificationsEnabled = (state: BCState): boolean => state.preferences.usePushNotifications
