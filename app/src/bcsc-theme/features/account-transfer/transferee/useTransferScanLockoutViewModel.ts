import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { useRateLimitWait } from '@/bcsc-theme/state/rate-limit/useRateLimitWait'
import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { HelpCentreUrl } from '@/constants'
import { useFocusEffect } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'

export const useTransferScanLockoutViewModel = (
  navigation: StackNavigationProp<BCSCMainStackParams, BCSCScreens.TransferScanLockout>
) => {
  const wait = useRateLimitWait(RateLimitedAction.QRTransfer)
  const isWaiting = wait.type === RateLimitWaitType.Waiting
  const minutes = wait.type === RateLimitWaitType.Waiting ? wait.minutes : 0

  // On focus too, so a wait that ends behind the help page closes this screen on the way back
  useFocusEffect(
    useCallback(() => {
      if (!isWaiting) {
        navigation.goBack()
      }
    }, [isWaiting, navigation])
  )

  const handleOpenHelp = useCallback(
    (url: HelpCentreUrl, title: string) => {
      navigation.navigate(BCSCScreens.MainWebView, { url, title })
    },
    [navigation]
  )

  return { isWaiting, minutes, handleOpenHelp }
}
