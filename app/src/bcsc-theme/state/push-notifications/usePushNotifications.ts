import { BCState } from '@/store'
import { hasPromptedForNotifications, setup } from '@/utils/PushNotificationsHelper'
import { DispatchAction, useStore } from '@bifold/core'
import { useCallback, useMemo } from 'react'
import { selectPushNotificationsEnabled } from './selectors'

const readNotificationPrompted = () => hasPromptedForNotifications()

const requestNotificationPermission = () => setup()

/**
 * Whether the user chose to receive push notifications, and the only BCSC code that writes it. A write changes what
 * this hook returns at once; Bifold's reducer persists it in the background. The OS permission is a separate fact
 * (`useNotificationPermissionStatus`).
 *
 * BCSC code also asks for that permission and reads whether it has asked before through this hook, not through
 * `PushNotificationsHelper`; BC Wallet still calls the helper.
 *
 * The field lives in Bifold's `preferences` slice, and BC Wallet's Bifold screens use it directly:
 * - Bifold's `PushNotifications` onboarding screen writes it; its `TogglePushNotifications` settings screen reads and
 *   writes it.
 * - Bifold's write also marks `onboarding.didConsiderPushNotifications`, which BC Wallet's onboarding and
 *   `TogglePushNotifications` read.
 * - The app's `LOAD_STATE` loads the slice at startup and fills in the default for a missing field.
 * Moving the field off that slice breaks those BC Wallet screens, so they have to take it from the app first.
 *
 * @returns Whether push notifications are on; a write to turn them on or off; `readNotificationPrompted`, false
 *   when nothing is recorded or it can't be read; and `requestNotificationPermission`, which shows the OS prompt
 *   when needed, records that the user was asked and resolves with their answer. It rejects, with nothing
 *   recorded, if the request fails.
 */
export const usePushNotifications = () => {
  const [store, dispatch] = useStore<BCState>()

  const pushNotificationsEnabled = selectPushNotificationsEnabled(store)

  const updatePushNotifications = useCallback(
    (enabled: boolean) => dispatch({ type: DispatchAction.USE_PUSH_NOTIFICATIONS, payload: [enabled] }),
    [dispatch]
  )

  return useMemo(
    () => ({
      pushNotificationsEnabled,
      updatePushNotifications,
      readNotificationPrompted,
      requestNotificationPermission,
    }),
    [pushNotificationsEnabled, updatePushNotifications]
  )
}
