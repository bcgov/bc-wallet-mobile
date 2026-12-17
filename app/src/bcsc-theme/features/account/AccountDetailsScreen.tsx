import useApi from '@/bcsc-theme/api/hooks/useApi'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useAccount as useBCSCAccount } from '@/bcsc-theme/contexts/BCSCAccountContext'
import { LoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { useCardStatus } from '@/bcsc-theme/hooks/useCardStatus'
import useDataLoader from '@/bcsc-theme/hooks/useDataLoader'
import { useQuickLoginURL } from '@/bcsc-theme/hooks/useQuickLoginUrl'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { BCSCMainStackParams, BCSCScreens } from '@/bcsc-theme/types/navigators'
import { ErrorRegistry } from '@/errors'
import { createFailureError } from '@/errors/failureContext'
import { useAlerts } from '@/hooks/useAlerts'
import { TestIds } from '@/test-ids/registry'

import { InformationCard } from '@/bcsc-theme/components/InformationCard'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useTheme,
} from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AppState, AppStateStatus, Linking, StyleSheet, useWindowDimensions, View } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import AccountField from './components/AccountField'
import AccountPhoto from './components/AccountPhoto'

interface AccountDetailsScreenProps {
  navigation: StackNavigationProp<BCSCMainStackParams, BCSCScreens.AccountDetails>
}

const AccountDetailsScreen: React.FC<AccountDetailsScreenProps> = ({ navigation }) => {
  const { t } = useTranslation()
  const { Spacing, ColorPalette, Buttons } = useTheme()
  const { fontScale } = useWindowDimensions()
  const { metadata } = useApi()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { account, refreshAccount } = useBCSCAccount()
  const { nickname: storedNickname } = useAccount()
  const { isExpired } = useCardStatus()
  const alerts = useAlerts(navigation)
  const getQuickLoginURL = useQuickLoginURL()
  const [isDisabled, setIsDisabled] = useState(false)
  const openedWebview = useRef(false)

  const { load: loadBcscServiceClient, data: bcscServiceClient } = useDataLoader(metadata.getBCSCClientMetadata, {
    onError: (error) => logger.error('Error loading BCSC client metadata', error as Error),
  })

  useEffect(() => {
    loadBcscServiceClient()
  }, [loadBcscServiceClient])

  // Refresh user data when returning from the BCSC Account webview
  useEffect(() => {
    const appListener = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active' && openedWebview.current) {
        openedWebview.current = false
        setIsDisabled(false)
        refreshAccount()
      }
    })
    return () => appListener.remove()
  }, [refreshAccount])

  const openAccountWebview = useCallback(async () => {
    setIsDisabled(true)
    try {
      if (!bcscServiceClient) {
        return
      }
      const result = await getQuickLoginURL(bcscServiceClient)
      if (result.success) {
        await Linking.openURL(result.url)
        openedWebview.current = true
      } else if ('error' in result) {
        logger.debug(`AccountDetails: error generating quick login URL: ${result.error.fullMessage}`)
        alerts.loginDeviceErrorAlert(result.error)
      }
    } catch (error) {
      logger.error(`Error opening account webview: ${error}`)
      alerts.loginDeviceErrorAlert(
        createFailureError(ErrorRegistry.LOGIN_DEVICE_ERROR, {
          flow: 'account_details',
          step: 'open_webview',
          cause: error,
        })
      )
    } finally {
      setIsDisabled(false)
    }
  }, [alerts, bcscServiceClient, getQuickLoginURL, logger])

  const onEditNickname = useCallback(() => {
    navigation.navigate(BCSCScreens.EditNickname)
  }, [navigation])

  const styles = StyleSheet.create({
    container: {
      padding: Spacing.lg,
    },
    // Beside the 130pt photo the heading-sized name breaks mid-word once the OS font is large, so
    // stack the two instead (same switch Bifold's Settings screen makes for its rows).
    photoAndNameContainer: {
      flexDirection: fontScale >= 1.5 ? 'column' : 'row',
      alignItems: fontScale >= 1.5 ? 'flex-start' : 'center',
      gap: Spacing.md,
    },
    name: {
      flexShrink: 1,
      flexWrap: 'wrap',
      color: ColorPalette.brand.headerText,
    },
    warning: {
      marginTop: Spacing.lg,
    },
    buttonContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      flexWrap: 'wrap',
      flexShrink: 1,
    },
  })

  if (!account) {
    return <LoadingScreen />
  }

  const nickname = storedNickname?.trim() ?? ''
  const expiryValue = isExpired ? t('BCSC.AccountExpired.StaticBannerTitle') : account.card_expiry
  const accountType = account.card_type ?? t('BCSC.Account.AccountInfo.AccountTypeNonBCServicesCard')

  const controls = (
    <ControlContainer>
      <Button
        title={''}
        buttonType={ButtonType.Secondary}
        onPress={openAccountWebview}
        accessibilityLabel={t('BCSC.AccountDetails.SeeFullDetails')}
        accessibilityHint={t('Global.A11y.OpensInBrowser')}
        testID={testIdWithKey(TestIds.main.accountDetails.seeFullDetails)}
        disabled={isDisabled || !bcscServiceClient}
      >
        <View style={styles.buttonContent}>
          <ThemedText style={Buttons.secondaryText}>{t('BCSC.AccountDetails.SeeFullDetails')}</ThemedText>
          <Icon name="open-in-new" size={24} color={Buttons.secondaryText.color} />
        </View>
      </Button>
    </ControlContainer>
  )

  return (
    <ScreenWrapper padded={false} controls={controls} scrollViewContainerStyle={styles.container}>
      <View style={styles.photoAndNameContainer}>
        {account.picture ? <AccountPhoto photoUri={account.picture} /> : null}
        <ThemedText variant={'headingTwo'} style={styles.name}>
          {account.fullname_formatted}
        </ThemedText>
      </View>

      <InformationCard
        title={t('BCSC.Account.AccountInfo.InfoTitle')}
        subtext={t('BCSC.Account.AccountInfo.InfoDescription')}
        startIcon="information-outline"
      />

      <AccountField
        label={t('BCSC.AccountDetails.AccountNickname')}
        value={nickname}
        onEdit={onEditNickname}
        editAccessibilityLabel={t('BCSC.Settings.EditNickname')}
        testID={testIdWithKey(TestIds.main.accountDetails.nicknameField)}
      />
      <AccountField
        label={t('BCSC.Account.AccountInfo.AppExpiryDate')}
        value={expiryValue}
        testID={testIdWithKey(TestIds.main.accountDetails.appExpiryField)}
      />
      <AccountField
        label={t('BCSC.Account.AccountInfo.AccountType')}
        value={accountType}
        testID={testIdWithKey(TestIds.main.accountDetails.accountTypeField)}
      />
      <AccountField
        label={t('BCSC.Account.AccountInfo.Address')}
        value={account.address?.formatted ?? ''}
        onEdit={openAccountWebview}
        editAccessibilityLabel={t('BCSC.Account.AccountInfo.Address')}
        testID={testIdWithKey(TestIds.main.accountDetails.addressField)}
      />
      <AccountField
        label={t('BCSC.Account.AccountInfo.DateOfBirth')}
        value={account.birthdate ?? ''}
        testID={testIdWithKey(TestIds.main.accountDetails.dateOfBirthField)}
      />
      <AccountField
        label={t('BCSC.Account.AccountInfo.EmailAddress')}
        value={account.email ?? ''}
        testID={testIdWithKey(TestIds.main.accountDetails.emailField)}
      />
    </ScreenWrapper>
  )
}

export default AccountDetailsScreen
