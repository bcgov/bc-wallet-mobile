import { BCState, initialState } from '@/store'
import { selectPushNotificationsEnabled } from './selectors'

const stateWith = (preferences: Partial<BCState['preferences']>): BCState => ({
  ...initialState,
  preferences: { ...initialState.preferences, ...preferences },
})

describe('push notification selectors', () => {
  describe('selectPushNotificationsEnabled', () => {
    it.each([true, false])('reads push notifications as %s', (usePushNotifications) => {
      expect(selectPushNotificationsEnabled(stateWith({ usePushNotifications }))).toBe(usePushNotifications)
    })
  })
})
