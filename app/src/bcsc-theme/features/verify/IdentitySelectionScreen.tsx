import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { useLoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useVerificationReset } from '@/bcsc-theme/hooks/useVerificationReset'
import { useRateLimit } from '@/bcsc-theme/services/hooks/useRateLimit'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { useAlerts } from '@/hooks/useAlerts'
import { BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import ScanExampleImage from '@assets/img/scan_example.png'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useStore,
  useTheme,
} from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Image } from 'react-native'

const SCAN_EXAMPLE = Image.resolveAssetSource(ScanExampleImage).uri

type IdentitySelectionScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.IdentitySelection>
}

const IdentitySelectionScreen: React.FC<IdentitySelectionScreenProps> = ({
  navigation,
}: IdentitySelectionScreenProps) => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const [store] = useStore<BCState>()
  const { deviceCode, userCode } = useDeviceCodes()
  const { updateCardProcess, deleteScannedCardData: deleteCardInfo } = useSecureActions()
  const verificationReset = useVerificationReset()
  const loadingScreen = useLoadingScreen()
  const { getWait } = useRateLimit()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { failedToWriteToLocalStorageAlert } = useAlerts()

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if ((event.data.action.type === 'GO_BACK' || event.data.action.type === 'POP') && deviceCode && userCode) {
        // If the user has registered and backs out, reset the card registration process. The pop goes
        // ahead (the setup question is beneath), so the reset keeps the user in the verify flow rather than
        // unmounting the flow to Home, and the overlay stops the user racing the re-registration from
        // the setup question. A resumed initial route leaves by REPLACE, which keeps progress instead
        const stopLoading = loadingScreen.startLoading()
        void verificationReset({ inVerifyFlow: true }).finally(stopLoading)
      }
    })

    return unsubscribe
  }, [verificationReset, navigation, deviceCode, userCode, loadingScreen])

  const hasScannedCardData = Boolean(store.bcscSecure.birthdate || store.bcscSecure.serial)

  /**
   * Clears what an earlier attempt left on file and sets the card process before navigating, so a failed
   * storage write keeps the user here with an alert instead of in a flow whose state was half written.
   * The card data goes first: a card process left beside a stale serial would resume the wrong flow.
   */
  const startCardProcess = useCallback(
    async (
      cardProcess: CardProcess | null,
      screen: BCSCScreens.ScanSerial | BCSCScreens.DualIdentificationRequired
    ) => {
      try {
        if (hasScannedCardData) {
          await deleteCardInfo()
        }
        await updateCardProcess(cardProcess)
        navigation.navigate(screen)
      } catch (error) {
        logger.error('[IdentitySelection] Failed to reset the card process', error as Error)
        failedToWriteToLocalStorageAlert(error)
      }
    },
    [hasScannedCardData, deleteCardInfo, updateCardProcess, navigation, logger, failedToWriteToLocalStorageAlert]
  )

  const onPressScan = useCallback(async () => {
    if (getWait(RateLimitedAction.CardAdd).type === RateLimitWaitType.Waiting) {
      navigation.navigate(BCSCScreens.BirthdateLockout)
      return
    }

    await startCardProcess(null, BCSCScreens.ScanSerial)
  }, [getWait, navigation, startCardProcess])

  const onPressOtherID = useCallback(
    () => startCardProcess(CardProcess.NonBCSC, BCSCScreens.DualIdentificationRequired),
    [startCardProcess]
  )

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        accessibilityLabel={t('BCSC.IdentitySelection.Scan')}
        title={t('BCSC.IdentitySelection.Scan')}
        testID={testIdWithKey(TestIds.verify.identitySelection.scan)}
        onPress={onPressScan}
      />
      <Button
        buttonType={ButtonType.Secondary}
        accessibilityLabel={t('BCSC.IdentitySelection.UseOtherID')}
        title={t('BCSC.IdentitySelection.UseOtherID')}
        testID={testIdWithKey(TestIds.verify.identitySelection.otherId)}
        onPress={onPressOtherID}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      controls={controls}
      padded={false}
      scrollViewContainerStyle={{ gap: Spacing.md, padding: Spacing.lg }}
    >
      <ThemedText variant={'headingThree'} style={{ textAlign: 'center' }}>
        {t('BCSC.IdentitySelection.HaveABCSC')}
      </ThemedText>
      <Image
        source={{ uri: SCAN_EXAMPLE }}
        style={{ flexGrow: 1, width: '100%', aspectRatio: 1.6 }}
        resizeMode={'contain'}
      />
      <ThemedText variant={'headingThree'}>{t('BCSC.IdentitySelection.ScanTheBack')}</ThemedText>
      <ThemedText>{t('BCSC.IdentitySelection.LineUpParagraph')}</ThemedText>
    </ScreenWrapper>
  )
}

export default IdentitySelectionScreen
