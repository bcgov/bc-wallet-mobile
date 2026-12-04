import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useFcmService } from './FcmServiceContext'

/**
 * Hands over the login challenges held until the API client is ready or the app is active again, such
 * as one that arrived while the app was backgrounded. Runs at the root so that on an auto-lock the
 * main stack has already unsubscribed from pairing requests, and the request waits for sign-in.
 *
 * @param isClientReady - Whether the BCSC API client is ready.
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
