import { useAppInstall } from '@/bcsc-theme/state/app-install/useAppInstall'
import { useBCSCCredential } from '@/bcsc-theme/state/bcsc-credential/useBCSCCredential'
import { useCardInfo } from '@/bcsc-theme/state/card-info/useCardInfo'
import { useDeveloperSettings } from '@/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { selectVerificationState } from '@/bcsc-theme/state/verification/selectors'
import { PressableOpacity } from '@/components/PressableOpacity'
import { CONTACT_US_HELP_URL, hitSlop } from '@/constants'
import { AppError, ErrorRegistry } from '@/errors'
import { BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { formatBuildHistory } from '@/utils/app-build'
import { reportProblem } from '@/utils/logger'
import { Button, ButtonType, Link, testIdWithKey, ThemedText, useStore, useTheme } from '@bifold/core'
import Clipboard from '@react-native-clipboard/clipboard'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import CommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons'
import Icon from 'react-native-vector-icons/MaterialIcons'

const DESCRIPTION_MAX_LENGTH = 500
const COPY_FEEDBACK_MS = 2000

export interface ReportProblemModalProps {
  visible: boolean
  onClose: () => void
}

/**
 * A fully custom (React Native `Modal`) "Report a problem" flow.
 *
 * The form collects a free-text description and hands it to the shared `reportProblem()` pipeline
 * (see PR #4076), which sends it to remote logging (Loki) and returns a report ID. The modal then
 * swaps to a confirmation view showing that ID so the user can quote it to support.
 *
 * The modal is self-contained and rendered from the floating help menu, so it works in every stack
 * without registering a per-stack screen.
 */
export const ReportProblemModal = ({ visible, onClose }: ReportProblemModalProps) => {
  const { t } = useTranslation()
  const [store] = useStore<BCState>()
  const { cardProcess } = useCardInfo()
  const { hasCredentialRecord, credentialDeactivated } = useBCSCCredential()
  const { installId, buildHistory } = useAppInstall()
  const { environment, remoteLoggingSessionId } = useDeveloperSettings()
  const { isCardInactive } = selectVerificationState(store)
  const { Spacing, ColorPalette, TextTheme, maxFontSizeMultiplier } = useTheme()
  // Inset works inside this RN Modal because the app's root SafeAreaProvider context crosses the
  // modal boundary; applied as scroll padding so the action button clears the home indicator.
  const insets = useSafeAreaInsets()

  const [description, setDescription] = useState('')
  const [reportId, setReportId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const copyResetTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  // One-shot submit guard. The Bifold Button has no tap throttle, so without this a double-tap landing
  // before the confirmation view swaps the button out would send two reports. Reset on each (re)open,
  // alongside the confirmation state, so a modal closed by the parent still reopens on the form.
  const submittedRef = useRef(false)
  useEffect(() => {
    if (visible) {
      submittedRef.current = false
      setReportId(null)
      setCopied(false)
    }
  }, [visible])

  useEffect(() => {
    return () => {
      if (copyResetTimeout.current) {
        clearTimeout(copyResetTimeout.current)
      }
    }
  }, [])

  // Don't allow an empty/whitespace-only report — it would just be noise in the incident logs.
  const canSubmit = description.trim().length > 0

  const handleClose = useCallback(() => {
    // Reset so the modal opens fresh next time.
    setDescription('')
    setReportId(null)
    setCopied(false)
    onClose()
  }, [onClose])

  const handleSubmit = useCallback(() => {
    // Guard against double-submit (see submittedRef above) and empty content.
    if (submittedRef.current || description.trim().length === 0) {
      return
    }
    submittedRef.current = true

    const appError = AppError.fromErrorDefinition(ErrorRegistry.REPORT_PROBLEM)

    appError.addContext({
      state_ias_environment: environment.name,
      state_verified: hasCredentialRecord,
      state_credential_deactivated: credentialDeactivated,
      state_card_inactive: isCardInactive,
      state_in_verify_flow: store.bcscSecure.inVerifyFlow,
      state_card_process: cardProcess,
      // ...
    })

    // Send the report through the shared pipeline.
    // Showing the returned ID is what keeps the modal open on the confirmation view.
    const reportId = reportProblem({
      title: t('BCSC.ReportProblem.Title'),
      description: description.trim(),
      code: appError.statusCode,
      error: appError,
      installId, // App install ID
      buildHistory: formatBuildHistory(buildHistory),
      sessionId: remoteLoggingSessionId, // Remote logging session ID
    })

    setReportId(reportId)
  }, [
    description,
    environment.name,
    remoteLoggingSessionId,
    buildHistory,
    installId,
    hasCredentialRecord,
    credentialDeactivated,
    isCardInactive,
    store.bcscSecure.inVerifyFlow,
    cardProcess,
    t,
  ])

  const handleCopy = useCallback(() => {
    if (!reportId) {
      return
    }
    Clipboard.setString(reportId)
    setCopied(true)
    if (copyResetTimeout.current) {
      clearTimeout(copyResetTimeout.current)
    }
    copyResetTimeout.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS)
  }, [reportId])

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: ColorPalette.notification.popupOverlay,
    },
    sheet: {
      backgroundColor: ColorPalette.brand.primaryBackground,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      maxHeight: '90%',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.md,
    },
    content: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      gap: Spacing.md,
    },
    title: {
      textAlign: 'center',
      color: ColorPalette.brand.primary,
    },
    fieldLabel: {
      color: ColorPalette.brand.primary,
      marginBottom: Spacing.sm,
    },
    input: {
      ...TextTheme.normal,
      minHeight: 96,
      borderWidth: 1,
      borderColor: ColorPalette.grayscale.mediumGrey,
      borderRadius: 8,
      padding: Spacing.sm,
      textAlignVertical: 'top',
      backgroundColor: ColorPalette.grayscale.veryLightGrey,
    },
    successIcon: {
      alignSelf: 'center',
    },
    reportIdBox: {
      borderWidth: 1,
      borderColor: ColorPalette.brand.primary,
      borderRadius: 8,
      paddingVertical: Spacing.md,
      backgroundColor: ColorPalette.grayscale.veryLightGrey,
    },
    reportIdValue: {
      ...TextTheme.headingThree,
      textAlign: 'center',
      color: ColorPalette.brand.primary,
      letterSpacing: 2,
    },
    copyButton: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'center',
      gap: Spacing.sm,
      padding: Spacing.sm,
    },
    copyButtonText: {
      color: ColorPalette.brand.primary,
      fontWeight: 'bold',
    },
  })

  const renderForm = () => (
    <>
      <ThemedText variant="headingThree" style={styles.title}>
        {t('BCSC.ReportProblem.Title')}
      </ThemedText>

      <ThemedText>{t('BCSC.ReportProblem.Intro')}</ThemedText>

      <View>
        <ThemedText variant="bold" style={styles.fieldLabel}>
          {t('BCSC.ReportProblem.DescriptionLabel')}
        </ThemedText>
        <TextInput
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          style={styles.input}
          multiline
          maxLength={DESCRIPTION_MAX_LENGTH}
          value={description}
          onChangeText={setDescription}
          placeholder={t('BCSC.ReportProblem.DescriptionPlaceholder')}
          placeholderTextColor={ColorPalette.grayscale.mediumGrey}
          accessibilityLabel={t('BCSC.ReportProblem.DescriptionLabel')}
          testID={testIdWithKey(TestIds.reportProblem.description)}
        />
      </View>

      {/* Reporting-only disclaimer with an inline link to BC support for users who need a reply. */}
      <ThemedText>
        <ThemedText variant="bold">{t('BCSC.ReportProblem.NotePrefix')}</ThemedText>
        {t('BCSC.ReportProblem.NoteBody')}
        <Link
          linkText={t('BCSC.ReportProblem.SupportLink')}
          onPress={() => Linking.openURL(CONTACT_US_HELP_URL)}
        />{' '}
        <CommunityIcon
          name="open-in-new"
          size={16}
          color={ColorPalette.brand.link}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
      </ThemedText>

      <Button
        title={t('BCSC.ReportProblem.Submit')}
        accessibilityLabel={t('BCSC.ReportProblem.Submit')}
        testID={testIdWithKey(TestIds.reportProblem.submit)}
        buttonType={ButtonType.Primary}
        onPress={handleSubmit}
        disabled={!canSubmit}
      />
    </>
  )

  const renderConfirmation = () => (
    <>
      <ThemedText variant="headingThree" style={styles.title}>
        {t('BCSC.ReportProblem.SuccessTitle')}
      </ThemedText>

      <Icon
        name="check-circle"
        size={48}
        color={ColorPalette.brand.primary}
        style={styles.successIcon}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />

      <View>
        <ThemedText variant="bold" style={styles.fieldLabel}>
          {t('BCSC.ReportProblem.ReportIdLabel')}
        </ThemedText>
        <View style={styles.reportIdBox}>
          <ThemedText
            style={styles.reportIdValue}
            selectable
            accessibilityLabel={`${t('BCSC.ReportProblem.ReportIdLabel')}: ${reportId}`}
            testID={testIdWithKey(TestIds.reportProblem.reportId)}
          >
            {reportId}
          </ThemedText>
        </View>
        <PressableOpacity
          style={styles.copyButton}
          onPress={handleCopy}
          accessibilityRole="button"
          accessibilityLabel={copied ? t('Error.CodeCopied') : t('Error.CopyCode')}
          testID={testIdWithKey(TestIds.reportProblem.copyReportId)}
        >
          <CommunityIcon name={copied ? 'check' : 'content-copy'} size={20} color={ColorPalette.brand.primary} />
          <ThemedText style={styles.copyButtonText}>{copied ? t('Error.CodeCopied') : t('Error.CopyCode')}</ThemedText>
        </PressableOpacity>
      </View>

      <ThemedText>{t('BCSC.ReportProblem.ReportIdHint')}</ThemedText>

      <Button
        title={t('Global.Done')}
        accessibilityLabel={t('Global.Done')}
        testID={testIdWithKey(TestIds.reportProblem.done)}
        buttonType={ButtonType.Primary}
        onPress={handleClose}
      />
    </>
  )

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
      testID={testIdWithKey(TestIds.reportProblem.modal)}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.root}>
          {/* Backdrop tap dismisses the modal. Hidden from the accessibility tree so screen-reader users
              don't land on a full-screen "Close" target ahead of the form; they use the header X instead. */}
          <PressableOpacity
            style={StyleSheet.absoluteFill}
            onPress={handleClose}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
          <View style={styles.sheet}>
            <View style={styles.header}>
              <PressableOpacity
                onPress={handleClose}
                hitSlop={hitSlop}
                accessibilityRole="button"
                accessibilityLabel={t('Global.Close')}
                testID={testIdWithKey(TestIds.reportProblem.close)}
              >
                <Icon name="close" size={24} color={ColorPalette.brand.headerText} />
              </PressableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={[styles.content, { paddingBottom: Spacing.md + insets.bottom }]}
              keyboardShouldPersistTaps="handled"
            >
              {reportId ? renderConfirmation() : renderForm()}
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export default ReportProblemModal
