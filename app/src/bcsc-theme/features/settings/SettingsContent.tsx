import { ListButton, ListButtonGroup } from '@/bcsc-theme/components/ListButton'
import { useDeveloperModeUnlock } from '@/bcsc-theme/hooks/useDeveloperModeUnlock'
import { useAccount } from '@/bcsc-theme/state/account/useAccount'
import { useDeveloperSettings } from '@/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import { useVerificationState } from '@/bcsc-theme/state/verification/useVerificationState'
import { toAppError } from '@/bcsc-theme/utils/native-error-map'
import { PressableOpacity } from '@/components/PressableOpacity'
import { ACCESSIBILITY_URL, FEEDBACK_URL, hitSlop, TERMS_OF_USE_URL } from '@/constants'
import { ErrorRegistry } from '@/errors/errorRegistry'
import { BCDispatchAction, BCState } from '@/store'
import { TestIds } from '@/test-ids/registry'
import { a11yLabel } from '@/utils/accessibility'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import * as PushNotifications from '@/utils/PushNotificationsHelper'
import {
  AutoLockTime,
  ProofRequestExpirationTime,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  TOKENS,
  useServices,
  useStore,
  useTheme,
} from '@bifold/core'
import { useFocusEffect } from '@react-navigation/native'
import React, { PropsWithChildren, ReactNode, useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Linking, StyleSheet, TouchableWithoutFeedback, Vibration, View } from 'react-native'
import { AccountSecurityMethod, getAccountSecurityMethod } from 'react-native-bcsc-core'
import { getBuildNumber, getVersion } from 'react-native-device-info'
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import { useNotificationPermissionStatus } from './useNotificationPermissionStatus'

const TRANSITION_IN_DURATION = 200
const TRANSITION_OUT_DURATION = 150
const DEFAULT_ROTATION = 0
const HALF_ROTATION = 180
const SECTION_HEADER_ICON_SIZE = 22
/** Explore-by-touch uses layout bounds (hitSlop does not grow them), so icon buttons get a 44dp box. */
const TOUCH_TARGET = 44
const SECTION_HEADER_CHEVRON_OVERHANG = (TOUCH_TARGET - SECTION_HEADER_ICON_SIZE) / 2
/** Horizontal only: vertical slop reaches the control above, which loses its taps to the chevron on Android. */
const SECTION_HEADER_CHEVRON_HIT_SLOP = { ...hitSlop, top: 0, bottom: 0 }
const PROFILE_EDIT_ICON_SIZE = 20
const PROFILE_EDIT_OVERHANG = (TOUCH_TARGET - PROFILE_EDIT_ICON_SIZE) / 2
/** Top and right only: the account name sits to its left and a section chevron below. */
const PROFILE_EDIT_HIT_SLOP = { ...hitSlop, left: 0, bottom: 0 }

const noop = () => {
  // TODO: wire to real handler once the destination screen exists
}

interface SettingsContentProps {
  onContactUs: () => void
  onHelp: () => void
  onPrivacy: () => void
  onPressDeveloperMode: () => void
  onEditNickname?: () => void
  onAccountDetails?: () => void
  onContacts?: () => void
  onForgetAllPairings?: () => void
  onAutoLock?: () => void
  onProofRequestExpiration?: () => void
  onAppSecurity?: () => void
  onChangePIN?: () => void
  onResetWallet?: () => void
  onRemoveAccount?: () => void
  onScanMyQR?: () => void
  onSendProofRequest?: () => void
  onAddDevice?: () => void
  onMyDevices?: () => void
  // TODO (bm): stubs
  onNotifications?: () => void
}

type SectionStyles = ReturnType<typeof makeStyles>

const SectionHeader: React.FC<
  PropsWithChildren<{
    title: string
    iconName: string
    styles: SectionStyles
  }>
> = ({ title, iconName, styles, children }) => {
  const { t } = useTranslation()
  const { TextTheme } = useTheme()
  const [showSection, setShowSection] = useState(true)
  const hasToggled = useRef(false) // NOTE: Prevents the animation from running on mount
  const chevronRotation = useSharedValue(DEFAULT_ROTATION)

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronRotation.value}deg` }],
  }))

  const toggleSection = () => {
    hasToggled.current = true
    setShowSection((prev) => {
      const next = !prev
      chevronRotation.value = withTiming(next ? DEFAULT_ROTATION : HALF_ROTATION, {
        duration: TRANSITION_IN_DURATION,
      })
      return next
    })
  }

  return (
    <Animated.View layout={LinearTransition.duration(TRANSITION_IN_DURATION)}>
      <View style={styles.sectionHeader}>
        <Icon name={iconName} size={SECTION_HEADER_ICON_SIZE} color={TextTheme.bold.color} />
        <ThemedText variant="bold" style={styles.sectionHeaderText}>
          {title}
        </ThemedText>
        <PressableOpacity
          onPress={toggleSection}
          hitSlop={SECTION_HEADER_CHEVRON_HIT_SLOP}
          testID={testIdWithKey(TestIds.main.settings.sectionHeaderChevron)}
          accessibilityLabel={t(showSection ? 'Global.HideDetails' : 'Global.ShowDetails')}
          accessibilityRole="button"
          style={styles.sectionHeaderChevron}
        >
          <Animated.View style={chevronStyle}>
            <Icon name="chevron-down" size={SECTION_HEADER_ICON_SIZE} color={TextTheme.bold.color} />
          </Animated.View>
        </PressableOpacity>
      </View>
      {showSection ? (
        <Animated.View
          entering={hasToggled.current ? FadeIn.duration(TRANSITION_IN_DURATION) : undefined}
          exiting={FadeOut.duration(TRANSITION_OUT_DURATION)}
        >
          {children}
        </Animated.View>
      ) : null}
    </Animated.View>
  )
}

const Row: React.FC<{
  title: string
  endAdornment?: string
  textColor?: string
  startAdornment?: ReactNode
}> = ({ title, endAdornment, textColor, startAdornment }) => {
  const { ColorPalette, Spacing } = useTheme()
  const styles = StyleSheet.create({
    container: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    title: {
      flex: 1,
      color: textColor ?? ColorPalette.brand.headerText,
    },
    end: {
      fontWeight: 'bold',
      color: ColorPalette.brand.primary,
    },
  })
  return (
    <View style={styles.container}>
      {startAdornment}
      <ThemedText style={styles.title}>{title}</ThemedText>
      {endAdornment ? <ThemedText style={styles.end}>{endAdornment}</ThemedText> : null}
    </View>
  )
}

interface ProfileCardProps {
  isVerified: boolean
  styles: SectionStyles
  profileName: string
  onAccountDetails?: () => void
  onEditNickname?: () => void
}

/**
 * Verified-user profile card (account name + edit pencil). Renders nothing when the user isn't
 * verified. Extracted from AuthenticatedSection to keep that component's cognitive complexity down.
 */
const ProfileCard: React.FC<ProfileCardProps> = ({
  isVerified,
  styles,
  profileName,
  onAccountDetails,
  onEditNickname,
}) => {
  const { t } = useTranslation()
  const { ColorPalette } = useTheme()

  if (!isVerified) {
    return null
  }

  return (
    <View style={styles.sectionContainer}>
      <View style={styles.profileCard}>
        <PressableOpacity
          style={styles.profileMain}
          onPress={onAccountDetails ?? noop}
          accessibilityRole="button"
          accessibilityLabel={profileName}
          testID={testIdWithKey(TestIds.main.settings.profile)}
        >
          <Icon name="account" size={24} color={ColorPalette.brand.primary} />
          <ThemedText variant="bold" style={styles.profileName}>
            {profileName}
          </ThemedText>
        </PressableOpacity>
        {onEditNickname ? (
          <PressableOpacity
            onPress={onEditNickname}
            hitSlop={PROFILE_EDIT_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={t('BCSC.Settings.EditNickname')}
            testID={testIdWithKey(TestIds.main.settings.editProfile)}
            style={styles.profileEdit}
          >
            <Icon name="pencil" size={PROFILE_EDIT_ICON_SIZE} color={ColorPalette.brand.primary} />
          </PressableOpacity>
        ) : null}
      </View>
    </View>
  )
}

interface AuthenticatedSectionProps {
  styles: SectionStyles
  accountSecurityMethod: AccountSecurityMethod | undefined
  onAppSecurity?: () => void
  onChangePIN?: () => void
  onEditNickname?: () => void
  onAccountDetails?: () => void
  onAutoLock?: () => void
  onProofRequestExpiration?: () => void
  onForgetAllPairings?: () => void
  onResetWallet?: () => void
  onContacts?: () => void
  onScanMyQR?: () => void
  onSendProofRequest?: () => void
  onNotifications?: () => void
  onAddDevice?: () => void
  onMyDevices?: () => void
  onPressOptInAnalytics: () => void | Promise<void>
  onPressRemoveAccount?: () => void
}

const AuthenticatedSection: React.FC<AuthenticatedSectionProps> = ({
  styles,
  accountSecurityMethod,
  onAppSecurity,
  onChangePIN,
  onEditNickname,
  onAccountDetails,
  onAutoLock,
  onProofRequestExpiration,
  onForgetAllPairings,
  onResetWallet,
  onContacts,
  onScanMyQR,
  onSendProofRequest,
  onNotifications,
  onAddDevice,
  onMyDevices,
  onPressOptInAnalytics,
  onPressRemoveAccount,
}) => {
  const { t } = useTranslation()
  const [store] = useStore<BCState>()
  const { nickname } = useAccount()
  // Device transfer marks the user verified via a refresh token without a credential record, and such
  // users still need the device-management options (e.g. "Add another device"), so gate on IAS, not setup.
  const { isDeviceVerifiedByIas: isVerified } = useVerificationState()

  const { status: notificationStatus } = useNotificationPermissionStatus()

  // Hidden until the method is known: a row that appears or vanishes after mount slides every row below it.
  const isPinUser =
    accountSecurityMethod === AccountSecurityMethod.PinNoDeviceAuth ||
    accountSecurityMethod === AccountSecurityMethod.PinWithDeviceAuth
  const showChangePIN = isPinUser && Boolean(onChangePIN)
  const { developerModeEnabled, autoLockTime, proofRequestExpirationMs } = usePreferences()
  const showFeaturesSection = Boolean(onContacts) || developerModeEnabled
  const analyticsOptInText = store.bcsc.analyticsOptIn ? 'ON' : 'OFF'
  const notificationsOnText =
    notificationStatus === PushNotifications.NotificationPermissionStatus.GRANTED ? 'ON' : 'OFF'
  const isAutoLockNever = autoLockTime === AutoLockTime.Never
  const autoLockTimeText = isAutoLockNever ? t('AutoLockTimes.Never') : t('AutoLockTimes.Preview', { autoLockTime })
  // "min" can be read aloud as "minimum", so spell the unit out for screen readers
  const autoLockAccessibilityLabel = isAutoLockNever
    ? undefined
    : a11yLabel(t('Settings.AutoLockTimeAccessibilityLabel', { autoLockTime }))
  const proofRequestExpirationLabelKey =
    Object.entries(ProofRequestExpirationTime).find(([, value]) => value === proofRequestExpirationMs)?.[0] ??
    'FortyEightHours'
  const proofRequestExpirationText = t(`Developer.ProofRequestExpirationTimes.${proofRequestExpirationLabelKey}`)
  const profileName = nickname?.trim() || t('BCSC.Title')

  return (
    <>
      <ProfileCard
        isVerified={isVerified}
        styles={styles}
        profileName={profileName}
        onAccountDetails={onAccountDetails}
        onEditNickname={onEditNickname}
      />

      {showFeaturesSection ? (
        <SectionHeader title={t('BCSC.Settings.Features.Header')} iconName="bullhorn-outline" styles={styles}>
          <View style={styles.sectionContainer}>
            <ListButtonGroup>
              {[
                onContacts ? (
                  <ListButton
                    key="contacts"
                    onPress={onContacts}
                    testID={testIdWithKey(TestIds.main.settings.contacts)}
                  >
                    {t('BCSC.Settings.Features.Contacts')}
                  </ListButton>
                ) : null,
                developerModeEnabled ? (
                  <ListButton
                    key="scanqr"
                    onPress={onScanMyQR ?? noop}
                    testID={testIdWithKey(TestIds.main.settings.scanQr)}
                  >
                    {t('BCSC.Settings.Features.ScanQR')}
                  </ListButton>
                ) : null,
                developerModeEnabled ? (
                  <ListButton
                    key="proof"
                    onPress={onSendProofRequest ?? noop}
                    testID={testIdWithKey(TestIds.main.settings.sendProofRequest)}
                  >
                    {t('BCSC.Settings.Features.SendProofRequest')}
                  </ListButton>
                ) : null,
              ]}
            </ListButtonGroup>
          </View>
        </SectionHeader>
      ) : null}

      <SectionHeader title={t('BCSC.Settings.HeaderA')} iconName="cog-outline" styles={styles}>
        <View style={styles.sectionContainer}>
          <ListButtonGroup>
            {[
              onAppSecurity ? (
                <ListButton
                  key="security"
                  onPress={onAppSecurity}
                  testID={testIdWithKey(TestIds.main.settings.appSecurity)}
                >
                  {t('BCSC.Settings.AppSecurity.ChangeAppSecurity')}
                </ListButton>
              ) : null,
              showChangePIN ? (
                <ListButton key="pin" onPress={onChangePIN!} testID={testIdWithKey(TestIds.main.settings.changePin)}>
                  {t('BCSC.Settings.ChangePIN.ButtonTitle')}
                </ListButton>
              ) : null,
              onAutoLock ? (
                <ListButton
                  key="lock"
                  onPress={onAutoLock}
                  accessibilityLabel={autoLockAccessibilityLabel}
                  testID={testIdWithKey(TestIds.main.settings.autoLock)}
                >
                  <Row title={t('BCSC.Settings.AutoLockTime')} endAdornment={autoLockTimeText} />
                </ListButton>
              ) : null,
              developerModeEnabled && onProofRequestExpiration ? (
                <ListButton
                  key="proofRequestExpiration"
                  onPress={onProofRequestExpiration}
                  testID={testIdWithKey(TestIds.main.settings.proofRequestExpiration)}
                >
                  <Row title={t('BCSC.Settings.ProofRequestExpiry')} endAdornment={proofRequestExpirationText} />
                </ListButton>
              ) : null,
              <ListButton
                key="notifications"
                onPress={onNotifications ?? noop}
                testID={testIdWithKey(TestIds.main.settings.notifications)}
              >
                <Row title={t('BCSC.Settings.Notifications')} endAdornment={notificationsOnText} />
              </ListButton>,
              <ListButton
                key="analytics"
                onPress={onPressOptInAnalytics}
                testID={testIdWithKey(TestIds.main.settings.analyticsOptIn)}
              >
                <Row title={t('BCSC.Settings.AnalyticsOptIn')} endAdornment={analyticsOptInText} />
              </ListButton>,
              isVerified ? (
                <ListButton
                  key="adddevice"
                  onPress={onAddDevice ?? noop}
                  testID={testIdWithKey(TestIds.main.settings.addDevice)}
                >
                  {t('BCSC.Settings.AddDevice')}
                </ListButton>
              ) : null,
              isVerified ? (
                <ListButton
                  key="mydevices"
                  onPress={onMyDevices ?? noop}
                  testID={testIdWithKey(TestIds.main.settings.myDevices)}
                >
                  <Row title={t('BCSC.Settings.MyDevices')} />
                </ListButton>
              ) : null,
              isVerified && onForgetAllPairings ? (
                <ListButton
                  key="forget"
                  onPress={onForgetAllPairings}
                  testID={testIdWithKey(TestIds.main.settings.forgetPairings)}
                >
                  {t('BCSC.Settings.ForgetPairings')}
                </ListButton>
              ) : null,
              onResetWallet ? (
                <ListButton
                  key="reset"
                  onPress={onResetWallet}
                  testID={testIdWithKey(TestIds.main.settings.resetWallet)}
                >
                  <Row title={t('BCSC.Settings.ResetWallet')} />
                </ListButton>
              ) : null,
              onPressRemoveAccount ? (
                <ListButton
                  key="remove"
                  onPress={onPressRemoveAccount}
                  testID={testIdWithKey(TestIds.main.settings.removeAccount)}
                >
                  <Row title={t('BCSC.Settings.RemoveAccount')} />
                </ListButton>
              ) : null,
            ]}
          </ListButtonGroup>
        </View>
      </SectionHeader>
    </>
  )
}

const makeStyles = (
  Spacing: { lg: number; md: number; sm: number; xs: number },
  ColorPalette: { brand: { tertiaryBackground: string; headerText: string } }
) =>
  StyleSheet.create({
    container: {
      padding: Spacing.lg,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingVertical: Spacing.md,
    },
    sectionHeaderText: {
      flexShrink: 1,
    },
    sectionContainer: {
      gap: Spacing.xs / 2,
      borderRadius: Spacing.sm,
      overflow: 'hidden',
    },
    sectionHeaderChevron: {
      marginLeft: 'auto',
      minWidth: TOUCH_TARGET,
      minHeight: TOUCH_TARGET,
      // Icon pinned to the right edge; the box grows leftwards and into the row padding, staying
      // inside the row (Android clips a11y bounds to the parent) without moving the icon.
      alignItems: 'flex-end',
      justifyContent: 'center',
      marginVertical: -SECTION_HEADER_CHEVRON_OVERHANG,
    },
    profileCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: Spacing.md,
      backgroundColor: ColorPalette.brand.tertiaryBackground,
      borderRadius: Spacing.sm,
    },
    profileMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    profileName: {
      flexShrink: 1,
      color: ColorPalette.brand.headerText,
    },
    profileEdit: {
      minWidth: TOUCH_TARGET,
      minHeight: TOUCH_TARGET,
      // Like the chevron: icon pinned right, the box grows leftwards and into the card padding.
      alignItems: 'flex-end',
      justifyContent: 'center',
      marginVertical: -PROFILE_EDIT_OVERHANG,
    },
    versionContainer: {
      paddingTop: Spacing.md,
      gap: Spacing.xs,
    },
  })

/**
 * Shared settings content component that can be used across different navigation stacks.
 * Receives navigation callbacks as props to handle stack-specific navigation.
 */
export const SettingsContent: React.FC<SettingsContentProps> = ({
  onContactUs,
  onHelp,
  onPrivacy,
  onPressDeveloperMode,
  onEditNickname,
  onAccountDetails,
  onForgetAllPairings,
  onAutoLock,
  onProofRequestExpiration,
  onAppSecurity,
  onChangePIN,
  onResetWallet,
  onRemoveAccount,
  onContacts,
  onScanMyQR,
  onSendProofRequest,
  onNotifications,
  onAddDevice,
  onMyDevices,
}) => {
  const { t } = useTranslation()
  const { Spacing, ColorPalette } = useTheme()
  const [store, dispatch] = useStore<BCState>()
  const { environment } = useDeveloperSettings()
  const { developerModeEnabled } = usePreferences()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const accountSecurityMethod = store.bcscSecure.securityMethod
  const isAuthenticated = store.authentication.didAuthenticate

  const styles = makeStyles(Spacing, ColorPalette)

  const onDevModeTriggered = () => {
    Vibration.vibrate()
    onPressDeveloperMode()
  }
  // Bifold's hook writes developer mode itself rather than through usePreferences; kept on purpose (#5197)
  const { incrementDeveloperMenuCounter } = useDeveloperModeUnlock(onDevModeTriggered)

  useFocusEffect(
    useCallback(() => {
      // Hydration puts the method in secure state, so the rows are right on the first frame. Read the
      // native account record only when it is missing, and never before authentication (no record yet).
      if (!isAuthenticated || accountSecurityMethod) {
        return
      }
      const fetchAccountSecurityMethod = async () => {
        try {
          const method = await getAccountSecurityMethod()
          dispatch({ type: BCDispatchAction.UPDATE_SECURE_SECURITY_METHOD, payload: [method] })
        } catch (error) {
          const appError = toAppError(error, ErrorRegistry.DEVICE_AUTHORIZATION_ERROR)
          logger.error(`Error fetching app security method [${appError.appEvent}]`, appError)
        }
      }
      void fetchAccountSecurityMethod()
    }, [logger, isAuthenticated, accountSecurityMethod, dispatch])
  )

  const onPressTermsOfUse = async () => {
    try {
      await Linking.openURL(TERMS_OF_USE_URL)
    } catch (error) {
      logger.error('Error opening Terms of Use URL', error instanceof Error ? error : new Error(String(error)))
    }
  }

  const onPressFeedback = async () => {
    try {
      await Linking.openURL(FEEDBACK_URL)
    } catch (error) {
      logger.error('Error opening Feedback URL', error instanceof Error ? error : new Error(String(error)))
    }
  }

  const onPressAccessibility = async () => {
    try {
      await Linking.openURL(ACCESSIBILITY_URL)
    } catch (error) {
      logger.error('Error opening Accessibility URL', error instanceof Error ? error : new Error(String(error)))
    }
  }

  const onPressOptInAnalytics = async () => {
    if (store.bcsc.analyticsOptIn) {
      Analytics.stopTracking()
      dispatch({ type: BCDispatchAction.UPDATE_ANALYTICS_OPT_IN, payload: [false] })
      return
    }

    try {
      await Analytics.initializeTracker(environment.analyticsAppId)
      dispatch({ type: BCDispatchAction.UPDATE_ANALYTICS_OPT_IN, payload: [true] })
    } catch (error) {
      logger.error(
        'Failed to initialize analytics tracker on opt-in',
        {
          file: 'SettingsContent.tsx',
        },
        error as Error
      )
    }
  }

  return (
    <ScreenWrapper padded={false} scrollViewContainerStyle={styles.container}>
      {isAuthenticated ? (
        <AuthenticatedSection
          styles={styles}
          accountSecurityMethod={accountSecurityMethod}
          onAppSecurity={onAppSecurity}
          onChangePIN={onChangePIN}
          onEditNickname={onEditNickname}
          onAccountDetails={onAccountDetails}
          onAutoLock={onAutoLock}
          onProofRequestExpiration={onProofRequestExpiration}
          onForgetAllPairings={onForgetAllPairings}
          onResetWallet={onResetWallet}
          onPressOptInAnalytics={onPressOptInAnalytics}
          onPressRemoveAccount={onRemoveAccount}
          onContacts={onContacts}
          onScanMyQR={onScanMyQR}
          onSendProofRequest={onSendProofRequest}
          onNotifications={onNotifications}
          onAddDevice={onAddDevice}
          onMyDevices={onMyDevices}
        />
      ) : null}

      <SectionHeader title={t('BCSC.Settings.HelpHeader')} iconName="help-circle-outline" styles={styles}>
        <View style={styles.sectionContainer}>
          <ListButtonGroup>
            <ListButton onPress={onHelp} testID={testIdWithKey(TestIds.main.settings.help)}>
              {t('BCSC.Settings.HelpUsingApp')}
            </ListButton>
            <ListButton onPress={onContactUs} testID={testIdWithKey(TestIds.main.settings.contactUs)}>
              {t('BCSC.Settings.ContactUs')}
            </ListButton>
            <ListButton
              onPress={onPressFeedback}
              testID={testIdWithKey(TestIds.main.settings.feedback)}
              accessibilityLabel={a11yLabel(t('BCSC.Settings.GiveFeedback'))}
              accessibilityHint={t('Global.A11y.OpensInBrowser')}
            >
              <ThemedText style={{ flex: 1, color: ColorPalette.brand.headerText }}>
                {t('BCSC.Settings.GiveFeedback')}
              </ThemedText>
              <Icon name="open-in-new" size={20} color={ColorPalette.brand.headerText} />
            </ListButton>
          </ListButtonGroup>
        </View>
      </SectionHeader>

      <SectionHeader title={t('BCSC.Settings.MoreInfoHeader')} iconName="information-outline" styles={styles}>
        <View style={styles.sectionContainer}>
          <ListButtonGroup>
            <ListButton
              onPress={onPressAccessibility}
              testID={testIdWithKey(TestIds.main.settings.accessibility)}
              accessibilityLabel={a11yLabel(t('BCSC.Settings.Accessibility'))}
              accessibilityHint={t('Global.A11y.OpensInBrowser')}
            >
              <ThemedText style={{ flex: 1, color: ColorPalette.brand.headerText }}>
                {t('BCSC.Settings.Accessibility')}
              </ThemedText>
              <Icon name="open-in-new" size={20} color={ColorPalette.brand.headerText} />
            </ListButton>
            <ListButton
              onPress={onPressTermsOfUse}
              testID={testIdWithKey(TestIds.main.settings.termsOfUse)}
              accessibilityLabel={a11yLabel(t('BCSC.Settings.TermsOfUse'))}
              accessibilityHint={t('Global.A11y.OpensInBrowser')}
            >
              <ThemedText style={{ flex: 1, color: ColorPalette.brand.headerText }}>
                {t('BCSC.Settings.TermsOfUse')}
              </ThemedText>
              <Icon name="open-in-new" size={20} color={ColorPalette.brand.headerText} />
            </ListButton>
            <ListButton onPress={onPrivacy} testID={testIdWithKey(TestIds.main.settings.privacy)}>
              {t('BCSC.Settings.Privacy')}
            </ListButton>
            {developerModeEnabled ? (
              <ListButton
                key="dev"
                onPress={onPressDeveloperMode}
                testID={testIdWithKey(TestIds.main.settings.developerMode)}
              >
                {t('BCSC.Settings.DeveloperOptions')}
              </ListButton>
            ) : null}
          </ListButtonGroup>
        </View>
      </SectionHeader>

      <View style={styles.versionContainer}>
        {/* Hidden developer trigger, not a control: keep TalkBack off it (the text stays readable). */}
        <TouchableWithoutFeedback
          onPress={incrementDeveloperMenuCounter}
          disabled={developerModeEnabled}
          accessible={false}
          importantForAccessibility="no"
        >
          <View style={{ alignItems: 'center' }}>
            <ThemedText variant="labelSubtitle">{t('BCSC.Title')}</ThemedText>
            <ThemedText variant="labelSubtitle">{`Version ${getVersion()} (${getBuildNumber()})`}</ThemedText>
          </View>
        </TouchableWithoutFeedback>
      </View>
    </ScreenWrapper>
  )
}
