import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { TOKENS, useServices } from '@bifold/core'
import { NavigationProp, ParamListBase, useNavigation } from '@react-navigation/native'
import React, { useCallback } from 'react'
import NicknameForm from './components/NicknameForm'

const EditNicknameScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp<ParamListBase>>()
  const { updateNickname } = useAccount()
  const registration = useRegistrationService()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])

  const handleSubmit = useCallback(
    async (trimmedNickname: string) => {
      try {
        await registration.updateRegistration(trimmedNickname)
      } catch (apiError) {
        logger.error('Failed to update registration', { error: apiError })
        throw apiError
      }

      // only update if the API is successful
      updateNickname(trimmedNickname)

      navigation.goBack()
    },
    [updateNickname, navigation, registration, logger]
  )

  return <NicknameForm onSubmit={handleSubmit} isRenaming />
}

export default EditNicknameScreen
