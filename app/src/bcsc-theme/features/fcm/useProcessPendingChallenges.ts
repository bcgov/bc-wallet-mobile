import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useFcmService } from './FcmServiceContext'

/**
 * Flushes held login challenges, and on iOS the login requests still in Notification Centre, once the API
 * client is ready and the app is active. Runs at the root so that after an auto-lock the main stack has
 * already unsubscribed and the request waits for sign-in.
 */
export const useProcessPendingChallenges = (isClientReady: boolean): void => {
  const fcmService = useFcmService()
  const [isAppActive, setIsAppActive] = useState(AppState.currentState === 'active')

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setIsAppActive(nextState === 'active')
    })

    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (isClientReady && isAppActive) {
      void fcmService.viewModel.processPendingChallenges()
    }
  }, [isClientReady, isAppActive, fcmService.viewModel])
}
