import useApi from '@/bcsc-theme/api/hooks/useApi'
import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { useAlerts } from '@/hooks/useAlerts'
import { TOKENS, useServices } from '@bifold/core'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useState } from 'react'

export const useTransferQRInformationViewModel = () => {
  const navigation = useNavigation<StackNavigationProp<BCSCMainStackParams, BCSCScreens.TransferAccountQRInformation>>()
  const { deviceAttestation } = useApi()
  const { accountTransferUnavailableAlert } = useAlerts(navigation)
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const [isLoading, setIsLoading] = useState(false)

  // IAS rejects transfers approved by a suspended or deactivated mobile card, so check before showing a QR code
  const handleGetQRCode = useCallback(async () => {
    setIsLoading(true)
    let isActive = true
    try {
      isActive = await deviceAttestation.isDeviceActive()
    } catch (error) {
      // Advisory check: carry on, IAS still enforces the rule when the new device submits the attestation
      logger.warn('[TransferQRInformation] Failed to check mobile card status, continuing to QR code', {
        error: error as Error,
      })
    } finally {
      setIsLoading(false)
    }

    // The user may have left (e.g. header back) while the check was pending
    if (!navigation.isFocused()) {
      return
    }

    if (!isActive) {
      logger.info('[TransferQRInformation] Mobile card is not active, account transfer unavailable')
      accountTransferUnavailableAlert()
      return
    }
    navigation.navigate(BCSCScreens.TransferAccountQRDisplay)
  }, [deviceAttestation, logger, accountTransferUnavailableAlert, navigation])

  return { isLoading, handleGetQRCode }
}
