import BulletPoint from '@/bcsc-theme/components/BulletPoint'
import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { HighlightDivider } from '@/bcsc-theme/components/HighlightDivider'
import { InputWithValidation } from '@/bcsc-theme/components/InputWithValidation'
import useFocusFirstInvalidField from '@/bcsc-theme/hooks/useFocusFirstInvalidField'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { formStringLengths } from '@/constants'
import { BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  useAnimatedComponents,
  useStore,
  useTheme,
} from '@bifold/core'
import { a11yLabel } from '@utils/accessibility'
import React, { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { getNicknameValidationErrorKey } from '../../../utils/account-utils'

const FIELD_ORDER = ['accountNickname'] as const

interface NicknameFormProps {
  onSubmit: (trimmedNickname: string) => Promise<void> | void
  isRenaming?: boolean
}

const NicknameForm: React.FC<NicknameFormProps> = ({ onSubmit, isRenaming }) => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const { ButtonLoading } = useAnimatedComponents()
  const [store] = useStore<BCState>()
  const { nickname } = useAccount()
  const [accountNickname, setAccountNickname] = useState(nickname ?? '')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const { scrollViewRef, inputRefs, onFieldLayout, focusFirstInvalidField } = useFocusFirstInvalidField(FIELD_ORDER)

  const styles = StyleSheet.create({
    bulletPointContainer: {
      marginTop: Spacing.sm,
      marginLeft: Spacing.sm,
    },
    body: {
      marginTop: Spacing.md,
    },
    divider: {
      marginTop: Spacing.md,
    },
  })

  const handleChangeText = useCallback((text: string) => {
    setAccountNickname(text)
  }, [])

  const handleButtonPress = useCallback(async () => {
    const trimmedAccountNickname = accountNickname.trim()
    const validationErrorKey = getNicknameValidationErrorKey(store, trimmedAccountNickname)

    if (validationErrorKey) {
      const message = t(validationErrorKey)
      setError(message)
      focusFirstInvalidField({ accountNickname: message })
      return
    }

    setError(null)
    setLoading(true)

    try {
      await onSubmit(trimmedAccountNickname)
    } finally {
      setLoading(false)
    }
  }, [accountNickname, onSubmit, store, t, focusFirstInvalidField])

  const controls = (
    <ControlContainer>
      <Button
        title={t('BCSC.NicknameAccount.SaveAndContinue')}
        buttonType={ButtonType.Primary}
        testID={testIdWithKey(TestIds.main.editNickname.save)}
        accessibilityLabel={a11yLabel(t('BCSC.NicknameAccount.SaveAndContinue'))}
        onPress={handleButtonPress}
        disabled={loading}
      >
        {loading && <ButtonLoading />}
      </Button>
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      padded={false}
      keyboardActive
      controls={controls}
      scrollViewRef={scrollViewRef}
      scrollViewContainerStyle={{ padding: Spacing.lg }}
    >
      <ThemedText variant={'headingThree'} style={{ marginBottom: Spacing.md }}>
        {t('BCSC.NicknameAccount.EnterNickname')}
      </ThemedText>

      <InputWithValidation
        ref={inputRefs.accountNickname}
        id={'accountNickname'}
        label={t('BCSC.NicknameAccount.AccountName')}
        hideLabel
        value={accountNickname}
        onChangeText={handleChangeText}
        error={error}
        onErrorClear={() => setError(null)}
        onLayout={onFieldLayout('accountNickname')}
        textInputProps={{
          maxLength: formStringLengths.maximumLength,
          autoCorrect: false,
          autoCapitalize: 'sentences',
        }}
      />

      {error ? null : <HighlightDivider style={styles.divider} />}

      <ThemedText style={styles.body}>
        {isRenaming ? t('BCSC.NicknameAccount.EditAccountName') : t('BCSC.NicknameAccount.CreateAccountName')}
      </ThemedText>

      <View style={styles.bulletPointContainer}>
        <BulletPoint pointsText={t('BCSC.NicknameAccount.AccountNameDescription1')} />
        <BulletPoint pointsText={t('BCSC.NicknameAccount.AccountNameDescription2')} />
      </View>
    </ScreenWrapper>
  )
}

export default NicknameForm
