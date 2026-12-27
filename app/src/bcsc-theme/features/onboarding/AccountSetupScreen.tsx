import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useLoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { selectCardInfo } from '@/bcsc-theme/state/card-info/selectors'
import { selectDeviceCodes } from '@/bcsc-theme/state/device-codes/selectors'
import { selectAdditionalEvidence } from '@/bcsc-theme/state/evidence/selectors'
import { selectVerificationProgress } from '@/bcsc-theme/state/verification-progress/selectors'
import { useVerificationProgress } from '@/bcsc-theme/state/verification-progress/useVerificationProgress'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { AccountSetupType, BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import AddDeviceHands from '@assets/img/add-device-hands.svg'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useAnimatedComponents,
  useServices,
  useStore,
  useTheme,
} from '@bifold/core'
import { useFocusEffect } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'

interface AccountSetupScreenProps {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.AccountSetup>
}

const AccountSetupScreen = ({ navigation }: AccountSetupScreenProps) => {
  const [store] = useStore<BCState>()
  const { updateAccountSetupType } = useVerificationProgress()
  const { t } = useTranslation()
  const { Spacing, ColorPalette } = useTheme()
  const { ButtonLoading } = useAnimatedComponents()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const cleanUpAbandonedTransfer = useAbandonedTransferCleanup()
  const registrationService = useRegistrationService()
  const loadingScreen = useLoadingScreen()
  /** The setup choice whose device registration is in flight, if any. */
  const [registeringFor, setRegisteringFor] = useState<AccountSetupType | null>(null)
  const storeRef = useRef(store)
  const loadingScreenRef = useRef(loadingScreen)

  storeRef.current = store
  loadingScreenRef.current = loadingScreen

  // Arriving (back) at the setup question abandons a previous transfer: clear the choice and undo any device
  // authorization it left (see useAbandonedTransferCleanup)
  useFocusEffect(
    useCallback(() => {
      if (selectVerificationProgress(storeRef.current).accountSetupType !== AccountSetupType.TransferAccount) {
        return
      }

      updateAccountSetupType(undefined)

      const { deviceCode } = selectDeviceCodes(storeRef.current)
      if (
        deviceCode &&
        !selectCardInfo(storeRef.current).serial &&
        !selectAdditionalEvidence(storeRef.current).length
      ) {
        const stopLoading = loadingScreenRef.current.startLoading()
        void cleanUpAbandonedTransfer().finally(stopLoading)
      }
    }, [updateAccountSetupType, cleanUpAbandonedTransfer])
  )

  const styles = StyleSheet.create({
    contentContainer: {
      flexGrow: 1,
      gap: Spacing.lg,
    },
    image: {
      marginTop: Spacing.xxl,
      alignItems: 'center',
    },
  })

  // Registering the device is a network round trip. It waits on the pressed button, inside the card,
  // rather than under the global overlay: the overlay hides this screen, and released as the push to
  // the next step started it left the slide beginning from a screen that had just been hidden. A device
  // that is already registered (back from the identity step, a restart, a resumed journey) has nothing
  // to wait for and moves on at once.
  const chooseSetupType = useCallback(
    async (setupType: AccountSetupType, goToNextStep: () => void) => {
      if (!registrationService.isRegistered) {
        setRegisteringFor(setupType)
        try {
          await registrationService.ensureRegistered()
        } catch (error) {
          logger.error(`[AccountSetupScreen] Failed to register the device for ${setupType}`, error as Error)
          return
        } finally {
          setRegisteringFor(null)
        }

        // Back stays live during an in-card wait: a user who left has abandoned the choice
        if (!navigation.isFocused()) {
          return
        }
      }

      // Saved only once registered: a saved choice makes resume skip this screen
      updateAccountSetupType(setupType)
      goToNextStep()
    },
    [logger, navigation, registrationService, updateAccountSetupType]
  )

  // "Verify my identity" — verify a new account on this device via the identity steps.
  const handleAddAccount = useCallback(
    () => chooseSetupType(AccountSetupType.AddAccount, () => navigation.navigate(BCSCScreens.IdentitySelection)),
    [chooseSetupType, navigation]
  )

  // "Add from my other device" — transfer an already-verified account by scanning the QR
  // shown on the other device, skipping the identity verification steps.
  const handleTransferAccount = useCallback(
    () =>
      chooseSetupType(AccountSetupType.TransferAccount, () =>
        navigation.navigate(BCSCScreens.TransferAccountInstructions)
      ),
    [chooseSetupType, navigation]
  )

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.AccountSetup.AddAccount')}
        onPress={handleAddAccount}
        accessibilityLabel={t('BCSC.AccountSetup.AddAccount')}
        testID={testIdWithKey(TestIds.verify.accountSetup.addAccount)}
        disabled={registeringFor !== null}
      >
        {registeringFor === AccountSetupType.AddAccount && <ButtonLoading />}
      </Button>
      <Button
        buttonType={ButtonType.Secondary}
        title={t('BCSC.AccountSetup.TransferAccount')}
        onPress={handleTransferAccount}
        accessibilityLabel={t('BCSC.AccountSetup.TransferAccount')}
        testID={testIdWithKey(TestIds.verify.accountSetup.transferAccount)}
        disabled={registeringFor !== null}
      >
        {registeringFor === AccountSetupType.TransferAccount && <ButtonLoading />}
      </Button>
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      padded={false}
      controls={controls}
      scrollViewContainerStyle={{
        flexGrow: 1,
        gap: Spacing.md,
        padding: Spacing.lg,
      }}
    >
      <View style={styles.image}>
        <AddDeviceHands width={250} height={250} />
      </View>
      <ThemedText variant={'headingThree'} style={{ textAlign: 'center', color: ColorPalette.brand.primary }}>
        {t('BCSC.AccountSetup.Title')}
      </ThemedText>
      <ThemedText style={{ textAlign: 'center', fontSize: 20 }}>{t('BCSC.AccountSetup.Description')}</ThemedText>
    </ScreenWrapper>
  )
}

export default AccountSetupScreen
