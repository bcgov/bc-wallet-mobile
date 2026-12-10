import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { BCState } from '@/store'
import { useStore } from '@bifold/core'
import { useMemo } from 'react'
import { selectDeviceCodes } from './selectors'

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
  const [store] = useStore<BCState>()
  const { updateDeviceCodes, clearDeviceCodes } = useSecureActions()
  const { deviceCode, userCode, deviceCodeExpiresAt } = selectDeviceCodes(store)

  return useMemo(
    () => ({ deviceCode, userCode, deviceCodeExpiresAt, updateDeviceCodes, clearDeviceCodes }),
    [deviceCode, userCode, deviceCodeExpiresAt, updateDeviceCodes, clearDeviceCodes]
  )
}
