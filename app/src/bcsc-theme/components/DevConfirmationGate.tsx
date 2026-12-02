import { PINInput } from '@/bcsc-theme/components/PINInput'
import { TestIds } from '@/test-ids/registry'
import { ScreenWrapper, ThemedText, useTheme } from '@bifold/core'
import React, { PropsWithChildren, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet } from 'react-native'
import { getBuildNumber } from 'react-native-device-info'

/**
 * Shows a build-number input in place of dev-only UI until the user enters the app's build number, then the
 * children. A wrong number clears the input; there is no attempt limit. Confirmation lasts while it stays mounted.
 */
export const DevConfirmationGate = ({ children }: PropsWithChildren) => {
  const { t } = useTranslation()
  const { Spacing } = useTheme()
  const [confirmed, setConfirmed] = useState(false)
  // PINInput keeps its own value, so a new key remounts it empty after a wrong number
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState<string>()
  const buildNumber = useMemo(() => getBuildNumber(), [])

  const handleComplete = (entered: string) => {
    if (entered !== buildNumber) {
      setError(t('BCSC.DevConfirmationGate.Error'))
      setAttempt((previous) => previous + 1)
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
  })

  return (
    // Scrolls above the auto-opened keyboard, so large text can't push the input out of reach
    <ScreenWrapper keyboardActive padded={false} scrollViewContainerStyle={styles.container}>
      <ThemedText variant={'headingFour'}>{t('BCSC.DevConfirmationGate.Title')}</ThemedText>
      <ThemedText>{t('BCSC.DevConfirmationGate.Description')}</ThemedText>
      <PINInput
        key={attempt}
        length={buildNumber.length}
        autoFocus
        onPINChange={() => setError(undefined)}
        onPINComplete={handleComplete}
        errorMessage={error}
        testIDKey={TestIds.developer.confirmationGate.input}
        accessibilityLabel={t('BCSC.DevConfirmationGate.InputLabel')}
      />
    </ScreenWrapper>
  )
}

export default DevConfirmationGate
