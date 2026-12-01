import useApi from '@/bcsc-theme/api/hooks/useApi'
import CodeInput from '@/bcsc-theme/components/CodeInput'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { HighlightDivider } from '@/bcsc-theme/components/HighlightDivider'
import ReservedSpace from '@/bcsc-theme/components/ReservedSpace'
import useSecureActions from '@/bcsc-theme/hooks/useSecureActions'
import { useRateLimit } from '@/bcsc-theme/services/hooks/useRateLimit'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { useRateLimitWait } from '@/bcsc-theme/state/rate-limit/useRateLimitWait'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { PAIRING_CODE_LENGTH } from '@/constants'
import { BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useAnimatedComponents,
  usePreventDoublePress,
  useServices,
  useStore,
  useTheme,
} from '@bifold/core'
import { CommonActions } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Linking, Platform, View } from 'react-native'

type EmailConfirmationScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.EmailConfirmation>
  route: {
    params: {
      emailAddressId: string
    }
  }
}

const EmailConfirmationScreen = ({ navigation, route }: EmailConfirmationScreenProps) => {
  const { ColorPalette, Spacing } = useTheme()
  const [store] = useStore<BCState>()
  const { evidence } = useApi()
  const { updateUserInfo } = useSecureActions()
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [codeResent, setCodeResent] = useState(false)
  const { ButtonLoading } = useAnimatedComponents()
  const { emailAddressId } = route.params
  const [id, setId] = useState(emailAddressId)
  const { t } = useTranslation()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { preventDoublePress } = usePreventDoublePress()
  const { recordRateLimit } = useRateLimit()
  const wait = useRateLimitWait(RateLimitedAction.Email)
  const isWaiting = wait.type === RateLimitWaitType.Waiting
  const rateLimitMessage = t('BCSC.EmailConfirmation.RateLimited', { count: isWaiting ? wait.minutes : 10 })
  const codeResentMessage = t('BCSC.EmailConfirmation.NewCodeSent')
  // Sized for the longest message, with a two-digit wait, so the slot keeps one height whatever it shows
  const resendSlotReserve = [rateLimitMessage, codeResentMessage].reduce((a, b) => (b.length > a.length ? b : a))

  const handleSubmit = async () => {
    setError(null)

    try {
      setLoading(true)
      await evidence.sendEmailVerificationCode(code, id)
      await updateUserInfo({
        email: store.bcscSecure.emailAddress,
        isEmailVerified: true,
      })
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: BCSCScreens.EmailVerified }],
        })
      )
    } catch (error) {
      setCodeResent(false)

      if (recordRateLimit(RateLimitedAction.Email, error)) {
        return
      }

      if ((error as any)?.cause?.status === 404) {
        setCode('')
        setError(t('BCSC.EmailConfirmation.CodeDoesNotMatch'))
      } else {
        setError(t('BCSC.EmailConfirmation.ErrorTitle'))
      }
    } finally {
      setLoading(false)
    }
  }

  const handleResendCode = async () => {
    if (resendLoading) {
      return
    }

    setError(null)

    try {
      setResendLoading(true)

      if (!store.bcscSecure.emailAddress) {
        logger.error('No email address found in store')
        throw new Error('No email address found in store, cannot resend verification code')
      }

      const { email_address_id } = await evidence.createEmailVerification(store.bcscSecure.emailAddress)
      setId(email_address_id)
      setCodeResent(true)
    } catch (error) {
      if (recordRateLimit(RateLimitedAction.Email, error)) {
        return
      }

      setError(t('BCSC.EmailConfirmation.ErrorResendingCode'))
    } finally {
      setResendLoading(false)
    }
  }

  const handleGoToEmail = async () => {
    // iOS: message:// opens the Mail inbox. Android has no inbox URL scheme, so mailto:
    // opens the user's default mail app (via its compose entry point). openURL doesn't
    // require LSApplicationQueriesSchemes, so no Info.plist changes are needed.
    const emailAppUrl = Platform.OS === 'ios' ? 'message://' : 'mailto:'
    try {
      await Linking.openURL(emailAppUrl)
    } catch (error) {
      logger.error('Failed to open email app', error as Error)
    }
  }

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        onPress={preventDoublePress(handleSubmit)}
        disabled={isWaiting || code.length !== PAIRING_CODE_LENGTH}
        title={t('Global.Continue')}
        accessibilityLabel={t('Global.Continue')}
        testID={testIdWithKey(TestIds.verify.emailConfirmation.continue)}
      >
        {loading && <ButtonLoading />}
      </Button>
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      keyboardActive
      padded={false}
      controls={controls}
      scrollViewContainerStyle={{
        flexGrow: 1,
        gap: Spacing.md,
        padding: Spacing.lg,
      }}
    >
      <View style={{ gap: Spacing.sm }}>
        <ThemedText variant={'headingThree'} style={{ textAlign: 'center' }}>
          {t('BCSC.EmailConfirmation.EnterVerificationCode')}
        </ThemedText>
        <View>
          <ThemedText style={{ textAlign: 'center' }}>
            <Trans
              i18nKey={'BCSC.EmailConfirmation.CodeSentTo'}
              values={{ email: store.bcscSecure.emailAddress }}
              // An email address is plain text; escaping would show `&` as `&amp;`
              tOptions={{ interpolation: { escapeValue: false } }}
              components={{ b: <ThemedText variant={'bold'} /> }}
              t={t}
            />
          </ThemedText>
          <ThemedText style={{ textAlign: 'center' }}>{t('BCSC.EmailConfirmation.ArrivalTime')}</ThemedText>
        </View>
      </View>
      <CodeInput
        value={code}
        onChange={setCode}
        error={error}
        separator
        variant={'underline'}
        onErrorClear={() => setError(null)}
        reserveErrorSpaceFor={t('BCSC.EmailConfirmation.CodeDoesNotMatch')}
        textInputProps={{
          keyboardType: 'number-pad',
          textContentType: 'oneTimeCode',
          autoComplete: 'sms-otp',
          testID: testIdWithKey(TestIds.verify.emailConfirmation.codeInput),
          accessibilityLabel: 'Confirmation-Code-Input',
        }}
      />
      <HighlightDivider />
      <View>
        <ThemedText style={{ textAlign: 'center' }}>{t('BCSC.EmailConfirmation.CantFindCode')}</ThemedText>
        <ReservedSpace reserveFor={resendSlotReserve} textStyle={{ textAlign: 'center' }}>
          {isWaiting ? (
            <ThemedText
              style={{ textAlign: 'center', color: ColorPalette.semantic.error }}
              accessibilityLiveRegion={'polite'}
              testID={testIdWithKey(TestIds.verify.emailConfirmation.rateLimited)}
            >
              {rateLimitMessage}
            </ThemedText>
          ) : codeResent ? (
            <ThemedText
              style={{ textAlign: 'center' }}
              accessibilityLiveRegion={'polite'}
              testID={testIdWithKey(TestIds.verify.emailConfirmation.codeResent)}
            >
              {codeResentMessage}
            </ThemedText>
          ) : (
            <ThemedText
              style={{ textAlign: 'center', color: ColorPalette.brand.link }}
              onPress={loading ? undefined : preventDoublePress(handleResendCode)}
              accessibilityRole={'link'}
              accessibilityLabel={t('BCSC.EmailConfirmation.SendNewCode')}
              testID={testIdWithKey(TestIds.verify.emailConfirmation.resendCode)}
            >
              {t('BCSC.EmailConfirmation.SendNewCode')}
            </ThemedText>
          )}
        </ReservedSpace>
      </View>
      <ThemedText
        style={{ textAlign: 'center', color: ColorPalette.brand.link }}
        onPress={handleGoToEmail}
        accessibilityRole={'link'}
        accessibilityLabel={t('BCSC.EmailConfirmation.GoToMyEmail')}
        testID={testIdWithKey(TestIds.verify.emailConfirmation.goToMyEmail)}
      >
        {t('BCSC.EmailConfirmation.GoToMyEmail')}
      </ThemedText>
    </ScreenWrapper>
  )
}

export default EmailConfirmationScreen
