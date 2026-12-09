import { restoreInitialRoute } from '@/services/system-checks/system-modal'
import { useNavigation } from '@react-navigation/native'
import { useEffect } from 'react'

/**
 * Keeps the phase stack's initial route under a system modal it inherited from the previous phase, so the
 * modal can close once its condition clears (see `restoreInitialRoute`).
 *
 * @param initialRouteName - The route the phase stack starts on.
 */
export const useInitialRouteUnderSystemModals = (initialRouteName: string): void => {
  const navigation = useNavigation()

  useEffect(() => {
    restoreInitialRoute(navigation, initialRouteName)

    return navigation.addListener('state', () => restoreInitialRoute(navigation, initialRouteName))
  }, [navigation, initialRouteName])
}
