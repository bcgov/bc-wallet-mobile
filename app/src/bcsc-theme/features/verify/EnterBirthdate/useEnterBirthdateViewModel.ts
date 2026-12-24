import { DeviceVerificationOption } from '@/bcsc-theme/api/hooks/useAuthorizationApi'
import { useDeviceAuthorizationRecovery } from '@/bcsc-theme/hooks/useDeviceAuthorizationRecovery'
import { useAuthorizationService } from '@/bcsc-theme/services/hooks/useAuthorizationService'
import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { useCardInfo } from '@/bcsc-theme/state/card-info/useCardInfo'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { useVerificationRequest } from '@/bcsc-theme/state/verification-request/useVerificationRequest'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { getResumeStepRoute } from '@/bcsc-theme/utils/resume-step-route'
import { BCState } from '@/store'
import { TOKENS, useServices, useStore } from '@bifold/core'
import { CommonActions } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback } from 'react'

export const useEnterBirthdateViewModel = (
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.EnterBirthdate>
) => {
  const [store] = useStore<BCState>()
  const authorizationService = useAuthorizationService()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { serial: savedSerial, birthdate: savedBirthdate, updateSerialAndBirthdate, updateCardProcess } = useCardInfo()
  const { updateDeviceCodes } = useDeviceCodes()
  const { updateEmail } = useAccountFlags()
  const { updateVerificationOptions } = useVerificationRequest()
  const attemptWithRecovery = useDeviceAuthorizationRecovery()

  const authorizeDevice = useCallback(
    async (serial: string, date: Date) => {
      await updateSerialAndBirthdate({ birthdate: date })
      const deviceAuth = await attemptWithRecovery(
        () => authorizationService.authorizeDevice(serial, date, { cardNotFoundToScanningError: true }),
        BCSCScreens.EnterBirthdate
      )

      const expiresAt = new Date(Date.now() + deviceAuth.expires_in * 1000)
      await updateEmail({
        emailAddress: deviceAuth.verified_email,
        isEmailVerified: !!deviceAuth.verified_email,
      })
      await updateDeviceCodes({
        deviceCode: deviceAuth.device_code,
        userCode: deviceAuth.user_code,
        deviceCodeExpiresAt: expiresAt,
      })
      await updateCardProcess(deviceAuth.process)
      await updateVerificationOptions(deviceAuth.verification_options.split(' ') as DeviceVerificationOption[])

      logger.info(`Device authorized successfully, proceeding to verification steps: ${deviceAuth.process}`)

      // The dispatched store updates above won't be reflected in our `store` closure
      // until the next render, so build a predicted snapshot to compute the next route.
      const predictedStore: BCState = {
        ...store,
        bcscSecure: {
          ...store.bcscSecure,
          serial,
          birthdate: date,
          emailAddress: deviceAuth.verified_email,
          isEmailVerified: !!deviceAuth.verified_email,
          deviceCode: deviceAuth.device_code,
          userCode: deviceAuth.user_code,
          deviceCodeExpiresAt: expiresAt,
          cardProcess: deviceAuth.process,
        },
      }

      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [getResumeStepRoute(predictedStore)],
        })
      )
    },
    [
      authorizationService,
      attemptWithRecovery,
      navigation,
      logger,
      store,
      updateSerialAndBirthdate,
      updateEmail,
      updateDeviceCodes,
      updateCardProcess,
      updateVerificationOptions,
    ]
  )

  const isDateValid = (value: string): boolean => {
    const withoutSeparators = value.split('/').join('')
    if (withoutSeparators.length !== 8) {
      return true // allow partial input without showing an error
    }
    const regex = /^\d{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/
    if (!regex.test(value)) {
      return false
    }

    const [year, month, day] = value.split('/').map(Number)
    const parsedDate = new Date(year, month - 1, day)
    const isValidDate =
      parsedDate.getFullYear() === year && parsedDate.getMonth() === month - 1 && parsedDate.getDate() === day

    return isValidDate
  }

  return {
    serial: savedSerial,
    initialDate: savedBirthdate,
    authorizeDevice,
    isDateValid,
  }
}
