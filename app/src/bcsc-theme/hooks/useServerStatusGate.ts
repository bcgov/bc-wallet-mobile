import { useNavigation } from '@react-navigation/native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useServerStatus } from '../contexts/ServerStatusContext'

interface ServerStatusGate {
  /** Whether a press is waiting for the first server status: spin and disable the pressed button. */
  isWaiting: boolean
  /** Runs `onKnown` with whether IAS is up: at once when that is known, otherwise when the first status arrives. */
  runWhenKnown: () => void
}

/**
 * Holds an action that needs IAS, such as entering verification, until the first server status is known.
 * Screens do not wait for that status, which counts as available until it arrives, so an action that must
 * not start during an outage waits here instead.
 *
 * It waits on the status itself rather than one request, so a fetch replaced after a return from the
 * background still settles it. The action is dropped if the user has left the screen by then.
 *
 * @param onKnown - Runs the action, or shows the outage, given whether IAS is available. A failed check is not.
 * @returns Whether a press is waiting, and the press handler.
 */
export const useServerStatusGate = (onKnown: (isAvailable: boolean) => void): ServerStatusGate => {
  const navigation = useNavigation()
  const { isAvailable, hasChecked } = useServerStatus()
  const [isWaiting, setIsWaiting] = useState(false)
  const onKnownRef = useRef(onKnown)
  onKnownRef.current = onKnown

  useEffect(() => {
    if (!isWaiting || !hasChecked) {
      return
    }

    setIsWaiting(false)
    if (navigation.isFocused()) {
      onKnownRef.current(Boolean(isAvailable))
    }
  }, [isWaiting, hasChecked, isAvailable, navigation])

  const runWhenKnown = useCallback(() => {
    if (!hasChecked) {
      setIsWaiting(true)
      return
    }

    onKnownRef.current(Boolean(isAvailable))
  }, [hasChecked, isAvailable])

  return useMemo(() => ({ isWaiting, runWhenKnown }), [isWaiting, runWhenKnown])
}
