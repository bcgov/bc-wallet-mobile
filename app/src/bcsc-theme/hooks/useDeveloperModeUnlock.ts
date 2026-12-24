import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { useCallback, useMemo, useRef } from 'react'

export const DEVELOPER_MODE_UNLOCK_TAPS = 11

/**
 * Counts taps on a hidden trigger and turns developer mode on through `usePreferences` once there are enough.
 * Replaces Bifold's `useDeveloperMode`, which wrote the preference itself.
 *
 * @param onUnlocked - Called right after developer mode is turned on.
 * @returns `incrementDeveloperMenuCounter`, to call on each tap of the trigger.
 */
export const useDeveloperModeUnlock = (onUnlocked?: () => void) => {
  const { updateDeveloperMode } = usePreferences()
  const tapCount = useRef(0)

  const incrementDeveloperMenuCounter = useCallback(() => {
    tapCount.current += 1
    if (tapCount.current < DEVELOPER_MODE_UNLOCK_TAPS) {
      return
    }
    // Start over, so a later run of taps needs the full count again
    tapCount.current = 0
    updateDeveloperMode(true)
    onUnlocked?.()
  }, [updateDeveloperMode, onUnlocked])

  return useMemo(() => ({ incrementDeveloperMenuCounter }), [incrementDeveloperMenuCounter])
}
