import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { useTokenService } from '@/bcsc-theme/services/hooks/useTokenService'
import { useNonBCSCIdentity } from '@/bcsc-theme/state/non-bcsc-identity/useNonBCSCIdentity'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { getShortDisplayName } from '@/bcsc-theme/utils/account-utils'
import { BCDispatchAction, BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { useCallback, useState } from 'react'

const useVerificationResponseViewModel = () => {
  const [, dispatch] = useStore<BCState>()
  const { updateVerificationVideoSubmittedAt } = useVerificationMedia()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const registration = useRegistrationService()
  const { getCachedIdTokenMetadata } = useTokenService()
  const { completeVerification, clearAuthorizationRequest } = useSecureActions()
  const { clearUserMetadata } = useNonBCSCIdentity()
  const { clearVerificationRequestStatus } = useVerificationRequest()
  const [isSettingUpAccount, setIsSettingUpAccount] = useState(false)

  const handleUpdateRegistration = useCallback(
    async (nickname: string) => {
      try {
        await registration.updateRegistration(nickname)
      } catch (error) {
        const errMessage = error instanceof Error ? error.message : String(error)
        logger.error(`[handleUpdateRegistration] Failed to update registration: ${errMessage}`)
      }
    },
    [registration, logger]
  )

  const updateNicknameInLocalStorage = useCallback(
    (nickname: string) => {
      dispatch({ type: BCDispatchAction.UPDATE_NICKNAME, payload: [nickname] })
    },
    [dispatch]
  )

  const handleAccountSetup = useCallback(async () => {
    setIsSettingUpAccount(true)
    try {
      // this cleans up old metadata from the verification process (photos, address etc.)
      clearUserMetadata()
      // force a token exchange so the backend activates the device registration before navigation
      const token = await getCachedIdTokenMetadata({ refreshCache: true })
      // fallback to family_name to support mononyms
      const nickname = getShortDisplayName(token ?? {})
      updateNicknameInLocalStorage(nickname)
      // this updates their registration status with their nickname and new access tokens
      await handleUpdateRegistration(nickname)
      // this writes the credential record, so we know to navigate them to the correct stack
      await completeVerification()
      await clearAuthorizationRequest()

      clearVerificationRequestStatus()
      updateVerificationVideoSubmittedAt(undefined)
      setIsSettingUpAccount(false)
      // No imperative navigate: saving the record swaps VerifyStack for MainStack (#4368), and MainStack
      // stops registering this screen once verified, so neither host is left showing it (#4719)
    } catch (error) {
      const errMessage = error instanceof Error ? error.message : String(error)
      logger.error(`[handleAccountSetup] Failed to clean up verification process: ${errMessage}`)
      setIsSettingUpAccount(false)
    }
  }, [
    completeVerification,
    clearUserMetadata,
    clearAuthorizationRequest,
    handleUpdateRegistration,
    getCachedIdTokenMetadata,
    logger,
    updateNicknameInLocalStorage,
    clearVerificationRequestStatus,
    updateVerificationVideoSubmittedAt,
  ])
  return {
    isSettingUpAccount,
    handleAccountSetup,
  }
}

export default useVerificationResponseViewModel
