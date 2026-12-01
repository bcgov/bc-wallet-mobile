import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useLoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { useAbandonedTransferCleanup } from '@/bcsc-theme/hooks/useAbandonedTransferCleanup'
import { useRegistrationService } from '@/bcsc-theme/services/hooks/useRegistrationService'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { AccountSetupType, BCDispatchAction, BCState } from '@/store'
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
  const [store, dispatch] = useStore<BCState>()
  const { t } = useTranslation()
  const { Spacing, ColorPalette } = useTheme()
  const { ButtonLoading } = useAnimatedComponents()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const [isAddingAccount, setIsAddingAccount] = useState(false)
  const cleanUpAbandonedTransfer = useAbandonedTransferCleanup()
  const registrationService = useRegistrationService()
  const loadingScreen = useLoadingScreen()
  const storeRef = useRef(store)
  const loadingScreenRef = useRef(loadingScreen)

  storeRef.current = store
  loadingScreenRef.current = loadingScreen

  // Arriving (back) at the setup question abandons a previous transfer: clear the choice and undo any device
  // authorization it left (see useAbandonedTransferCleanup)
  useFocusEffect(
    useCallback(() => {
      const { bcsc, bcscSecure } = storeRef.current
      if (bcsc.accountSetupType !== AccountSetupType.TransferAccount) {
        return
      }

      dispatch({ type: BCDispatchAction.ACCOUNT_SETUP_TYPE, payload: [] })

      if (bcscSecure.deviceCode && !bcscSecure.serial && !bcscSecure.additionalEvidenceData.length) {
        const stopLoading = loadingScreenRef.current.startLoading()
        void cleanUpAbandonedTransfer().finally(stopLoading)
      }
    }, [dispatch, cleanUpAbandonedTransfer])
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

  useFocusEffect(
    useCallback(() => {
      // set loading state to false on unmount
      // so the user isn't stuck if they come back to this screen
      return () => {
        setIsAddingAccount(false)
      }
    }, [])
  )

  // "No, continue setup" — verify a new account on this device via the identity steps.
  const handleAddAccount = useCallback(async () => {
    setIsAddingAccount(true)

    const stopLoading = loadingScreen.startLoading()

    try {
      await registrationService.ensureRegistered()

      // Saved only once registered: a saved choice makes resume skip this screen
      dispatch({
        type: BCDispatchAction.ACCOUNT_SETUP_TYPE,
        payload: [AccountSetupType.AddAccount],
      })
      navigation.navigate(BCSCScreens.IdentitySelection)
    } catch (error) {
      setIsAddingAccount(false)
      logger.error('[AccountSetupScreen] Failed to ensure registration for add account', error as Error)
    } finally {
      stopLoading()
    }
  }, [dispatch, loadingScreen, logger, navigation, registrationService])

  // "Add from my other device" — transfer an already-verified account by scanning the QR
  // shown on the other device, skipping the identity verification steps.
  const handleTransferAccount = useCallback(async () => {
    const stopLoading = loadingScreen.startLoading()

    try {
      await registrationService.ensureRegistered()

      // Saved only once registered: a saved choice makes resume skip this screen
      dispatch({
        type: BCDispatchAction.ACCOUNT_SETUP_TYPE,
        payload: [AccountSetupType.TransferAccount],
      })
      navigation.navigate(BCSCScreens.TransferAccountInstructions)
    } catch (error) {
      logger.error('[AccountSetupScreen] Failed to ensure registration for transfer', error as Error)
    } finally {
      stopLoading()
    }
  }, [dispatch, loadingScreen, logger, navigation, registrationService])

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.AccountSetup.AddAccount')}
        onPress={handleAddAccount}
        accessibilityLabel={t('BCSC.AccountSetup.AddAccount')}
        testID={testIdWithKey(TestIds.verify.accountSetup.addAccount)}
        disabled={isAddingAccount}
      >
        {isAddingAccount && <ButtonLoading />}
      </Button>
      <Button
        buttonType={ButtonType.Secondary}
        title={t('BCSC.AccountSetup.TransferAccount')}
        onPress={handleTransferAccount}
        accessibilityLabel={t('BCSC.AccountSetup.TransferAccount')}
        testID={testIdWithKey(TestIds.verify.accountSetup.transferAccount)}
      />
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
