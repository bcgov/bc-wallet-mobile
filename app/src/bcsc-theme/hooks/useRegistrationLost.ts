import { readRegistrationLost } from '@/bcsc-theme/services/device-registration'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useEffect, useState } from 'react'

/**
 * Whether the phone has lost the registration its account names (see {@link readRegistrationLost}), read once per
 * launch as soon as an account is known.
 *
 * Startup does not wait for the read, so a phone that is fine never pays for it.
 *
 * @returns False until the read says the registration is lost, and when it can't tell
 */
export const useRegistrationLost = (): boolean => {
  const [store] = useStore<BCState>()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { hasAccount } = useAccount()
  const [registrationLost, setRegistrationLost] = useState(false)

  useEffect(() => {
    if (!store.stateLoaded || !hasAccount) {
      // The root never remounts, so an account set up after a reset must not start with the old answer
      setRegistrationLost(false)
      return
    }

    let superseded = false

    const checkRegistration = async () => {
      try {
        const lost = await readRegistrationLost()

        if (lost && !superseded) {
          logger.warn(
            '[useRegistrationLost] No signing key or registration token on this phone; it must be set up again'
          )
          setRegistrationLost(true)
        }
      } catch (error) {
        logger.warn('[useRegistrationLost] Could not tell whether the registration is still on this phone', { error })
      }
    }

    void checkRegistration()

    return () => {
      superseded = true
    }
  }, [store.stateLoaded, hasAccount, logger])

  return registrationLost
}
