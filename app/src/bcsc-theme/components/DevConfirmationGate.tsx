import CodeInput from '@/bcsc-theme/components/CodeInput'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import React, { PropsWithChildren, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import { getBuildNumber } from 'react-native-device-info'

/**
 * Shows the build-number cells in place of dev-only UI until the user enters the app's build number, then the
 * children. A wrong number clears the cells; there is no attempt limit. Confirmation lasts while it stays mounted.
 */
export const DevConfirmationGate = ({ children }: PropsWithChildren) => {
  const { t } = useTranslation()
  const { Spacing, ColorPalette } = useTheme()
  const [confirmed, setConfirmed] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const buildNumber = useMemo(() => getBuildNumber(), [])

  const handleChangeCode = (text: string) => {
    const digits = text.replaceAll(/\D/g, '')
    setCode(digits)

    if (digits.length < buildNumber.length) {
      return
    }

    if (digits !== buildNumber) {
      setCode('')
      setError(t('BCSC.DevConfirmationGate.Error'))
      return
    }

    setConfirmed(true)
  }

  if (confirmed) {
    return <>{children}</>
  }

  const styles = StyleSheet.create({
    container: {
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    errorText: {
      color: ColorPalette.semantic.error,
    },
  })

  return (
    <View style={styles.container}>
      <ThemedText variant={'headingThree'}>{t('BCSC.DevConfirmationGate.Title')}</ThemedText>
      <ThemedText>{t('BCSC.DevConfirmationGate.Description')}</ThemedText>
      <CodeInput
        value={code}
        onChange={handleChangeCode}
        error={error}
        onErrorClear={() => setError(null)}
        cellCount={buildNumber.length}
        textInputProps={{
          keyboardType: 'number-pad',
          autoComplete: 'off',
          autoCorrect: false,
          autoFocus: true,
          testID: testIdWithKey(TestIds.developer.confirmationGate.input),
          accessibilityLabel: t('BCSC.DevConfirmationGate.InputLabel'),
        }}
      />
    </View>
  )
}

export default DevConfirmationGate
