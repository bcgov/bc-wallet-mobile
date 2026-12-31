import useApi from '@/bcsc-theme/api/hooks/useApi'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { HighlightDivider } from '@/bcsc-theme/components/HighlightDivider'
import { InputWithValidation } from '@/bcsc-theme/components/InputWithValidation'
import useFocusFirstInvalidField from '@/bcsc-theme/hooks/useFocusFirstInvalidField'
import { useRateLimit } from '@/bcsc-theme/services/hooks/useRateLimit'
import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { CardProcess } from '@/bcsc-theme/state/card-info/card-process'
import { RateLimitedAction, RateLimitWaitType } from '@/bcsc-theme/state/rate-limit/rate-limit'
import { useRateLimitWait } from '@/bcsc-theme/state/rate-limit/useRateLimitWait'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { getResumeStepRoute } from '@/bcsc-theme/utils/resume-step-route'
import { EMAIL_MAX_LENGTH, emailSchema, parseField } from '@/bcsc-theme/utils/validation'
import BulletPointList from '@/components/BulletPointList'
import { BCSC_EMAIL_NOT_PROVIDED } from '@/constants'
import { isHandledAppError } from '@/errors/appError'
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
  useServices,
  useStore,
  useTheme,
} from '@bifold/core'
import { CommonActions } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from 'react-native'

const FIELD_ORDER = ['email'] as const

type EnterEmailScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.EnterEmail>
  route: {
    params: {
      cardProcess: CardProcess
    }
  }
}

const EnterEmailScreen = ({ navigation, route }: EnterEmailScreenProps) => {
  const { ColorPalette, Spacing } = useTheme()
  const { evidence } = useApi()
  const [store] = useStore<BCState>()
  const { emailAddress, updateEmail, updateUserSkippedEmailVerification } = useAccountFlags()
  const [email, setEmail] = useState(emailAddress || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { cardProcess } = route.params
  const { ButtonLoading } = useAnimatedComponents()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { t } = useTranslation()
  const { scrollViewRef, inputRefs, onFieldLayout, focusFirstInvalidField } = useFocusFirstInvalidField(FIELD_ORDER)

  const { recordRateLimit } = useRateLimit()
  const wait = useRateLimitWait(RateLimitedAction.Email)
  const isWaiting = wait.type === RateLimitWaitType.Waiting

  const isBCSCFlow = cardProcess !== CardProcess.NonBCSC

  const handleChangeEmail = (em: string) => {
    setEmail(em)
  }

  const handleSubmit = async () => {
    const parsedEmail = parseField(emailSchema, email)

    if (!parsedEmail.ok) {
      const message = t(parsedEmail.errorKey)
      setError(message)
      focusFirstInvalidField({ email: message })
      return
    }

    setError(null)

    try {
      setLoading(true)
      const normalizedEmail = parsedEmail.value
      const { email_address_id } = await evidence.createEmailVerification(normalizedEmail)
      await updateUserSkippedEmailVerification(false)
      await updateEmail({ emailAddress: normalizedEmail, isEmailVerified: false })
      navigation.navigate(BCSCScreens.EmailConfirmation, { emailAddressId: email_address_id })
    } catch (error: any) {
      if (recordRateLimit(RateLimitedAction.Email, error)) {
        return
      }

      const message = t('BCSC.EmailConfirmation.ErrorTitle')
      setError(message)

      // A handled error has already surfaced its own UI (eg. the session-expired modal); refocusing would
      // raise the keyboard over it, and the API client has already logged it.
      if (isHandledAppError(error)) {
        return
      }

      focusFirstInvalidField({ email: message })
      logger.error(t('BCSC.EmailConfirmation.ErrorTitle'), error)
    } finally {
      setLoading(false)
    }
  }

  const handleSkip = () => {
    Alert.alert(t('BCSC.EnterEmail.EmailSkip'), t('BCSC.EnterEmail.EmailSkipMessage'), [
      {
        text: t('BCSC.EnterEmail.EmailSkipButton'),
        style: 'cancel',
      },
      {
        text: t('BCSC.EnterEmail.EmailSkipButton2'),
        onPress: async () => {
          await updateEmail({ emailAddress: BCSC_EMAIL_NOT_PROVIDED, isEmailVerified: true })
          await updateUserSkippedEmailVerification(true)

          if (!navigation.isFocused()) {
            return
          }

          const predictedStore: BCState = {
            ...store,
            bcscSecure: {
              ...store.bcscSecure,
              emailAddress: BCSC_EMAIL_NOT_PROVIDED,
              isEmailVerified: true,
              userSkippedEmailVerification: true,
            },
          }
          const nextStep = getResumeStepRoute(predictedStore)

          // Email entry can be the only route in the stack, so there is nothing to go back to. Reset so Back
          // from the next step cannot reopen Email after the skip is saved.
          navigation.dispatch(CommonActions.reset({ index: 0, routes: [nextStep] }))
        },
      },
    ])
  }

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        onPress={handleSubmit}
        disabled={isWaiting}
        title={t('Global.Continue')}
        accessibilityLabel={t('Global.Continue')}
        testID={testIdWithKey(TestIds.verify.enterEmail.continue)}
      >
        {loading && <ButtonLoading />}
      </Button>
      {isBCSCFlow ? (
        <Button
          buttonType={ButtonType.Secondary}
          onPress={handleSkip}
          title={t('BCSC.EnterEmail.EmailSkipButton2')}
          accessibilityLabel={t('BCSC.EnterEmail.EmailSkipButton2')}
          testID={testIdWithKey(TestIds.verify.enterEmail.skip)}
        />
      ) : null}
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      keyboardActive
      padded={false}
      controls={controls}
      scrollViewRef={scrollViewRef}
      scrollViewContainerStyle={{
        flexGrow: 1,
        gap: Spacing.md,
        padding: Spacing.lg,
      }}
    >
      <ThemedText variant={'headingThree'}>{t('BCSC.EnterEmail.EnterEmailAddress')}</ThemedText>

      <InputWithValidation
        ref={inputRefs.email}
        id={'email'}
        label={t('BCSC.EnterEmail.EmailAddress')}
        hideLabel
        value={email}
        onChangeText={handleChangeEmail}
        error={isWaiting ? t('BCSC.EmailConfirmation.RateLimited', { count: wait.minutes }) : error}
        onErrorClear={() => setError(null)}
        keyboardType={'email-address'}
        onLayout={onFieldLayout('email')}
        textInputProps={{
          maxLength: EMAIL_MAX_LENGTH,
          autoCorrect: false,
          autoComplete: 'email',
          textContentType: 'emailAddress',
        }}
      />

      <HighlightDivider />

      <ThemedText>{t('BCSC.EnterEmail.EmailDescription1')}</ThemedText>
      <ThemedText variant={'headingFour'} style={{ color: ColorPalette.brand.primary }}>
        {t('BCSC.EnterEmail.EmailDescription2')}
      </ThemedText>
      <BulletPointList
        translationKeys={[
          'BCSC.EnterEmail.NotificationsBullet1',
          'BCSC.EnterEmail.NotificationsBullet2',
          'BCSC.EnterEmail.NotificationsBullet3',
        ]}
        iconColor={ColorPalette.brand.icon}
        iconSize={Spacing.xs}
      />
    </ScreenWrapper>
  )
}

export default EnterEmailScreen
