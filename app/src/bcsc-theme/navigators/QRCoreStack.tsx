import { useServerStatus } from '@/bcsc-theme/contexts/ServerStatusContext'
import { withAgentReadyGate } from '@/bcsc-theme/features/agent'
import ManualPairing from '@/bcsc-theme/features/pairing/ManualPairing'
import QRDisplay from '@/bcsc-theme/features/qr-core/QRDisplay'
import QRScannerScreen from '@/bcsc-theme/features/qr-core/QRScannerScreen'
import { useCardStatus } from '@/bcsc-theme/hooks/useCardStatus'
import { usePreferences } from '@/bcsc-theme/state/preferences/usePreferences'
import {
  BCSCMainStackParams,
  BCSCModals,
  BCSCQRCoreScreens,
  BCSCQRCoreTabParams,
  BCSCScreens,
} from '@/bcsc-theme/types/navigators'
import { DEFAULT_HEADER_TITLE_CONTAINER_STYLE, HelpCentreUrl, TAB_SCENE_CONTAINER_STYLE } from '@/constants'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey, ThemedText, TOKENS, useDefaultStackOptions, useServices, useTheme } from '@bifold/core'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { useNavigation } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import React, { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'
import { createFloatingHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { HeaderBackButton } from '../components/HeaderBackButton'
import { createTabHeader } from '../components/NavigationHeaders'

type TabBarIconProps = {
  focused: boolean
}

// The Scanner tab is intentionally NOT gated behind agent init. The camera and
// the pairing-code QR path must work even when the agent is still booting or has
// failed to initialize, so core BCSC flows (pairing-code login / pairing-code QR
// scan) never depend on agent health. The scanner reads the agent via
// `useBCSCAgent`, which returns `agent: null` while the agent is booting or has
// failed instead of throwing like Bifold's `useAgent` (it still requires the
// `BCSCAgentProvider`, which wraps this stack). Its URI strategies then degrade
// gracefully: a DIDComm scan without a ready agent surfaces an "AgentNotReady"
// message rather than blocking the whole screen.
const createQRBackButton = () => {
  const QRBackButton = () => {
    const navigation = useNavigation()

    return (
      <HeaderBackButton
        accessibilityLabel="Back"
        testID={testIdWithKey(TestIds.common.back)}
        onPress={() => navigation.getParent()?.goBack()}
      />
    )
  }
  return QRBackButton
}

const createTabBarIcon = (label: string, iconName: string) => {
  const TabBarIconComponent = ({ focused }: TabBarIconProps): React.JSX.Element => {
    const { TabTheme, TextTheme, Spacing } = useTheme()
    const { fontScale } = useWindowDimensions()
    const showLabels = fontScale * TabTheme.tabBarTextStyle.fontSize < 18

    return (
      <View style={{ ...TabTheme.tabBarContainerStyle, justifyContent: showLabels ? 'flex-end' : 'center' }}>
        <Icon
          name={iconName}
          size={focused ? Spacing.lg + 2 : Spacing.lg}
          color={focused ? TabTheme.tabBarActiveTintColor : TabTheme.tabBarInactiveTintColor}
        />
        {showLabels && (
          <ThemedText
            variant={'labelSubtitle'}
            style={{
              ...TabTheme.tabBarTextStyle,
              color: focused ? TabTheme.tabBarActiveTintColor : TabTheme.tabBarInactiveTintColor,
              fontFamily: focused ? TextTheme.bold.fontFamily : TextTheme.normal.fontFamily,
            }}
          >
            {label}
          </ThemedText>
        )}
      </View>
    )
  }

  return TabBarIconComponent
}

// Unlike the Scanner tab, the Display tab calls a Bifold connection hook as it renders, which throws
// until the agent is ready, so it waits behind the gate.
const ScopedQRDisplay = withAgentReadyGate(QRDisplay, testIdWithKey(TestIds.main.qrDisplay.loading))

const QRCoreStack: React.FC = () => {
  const Tab = createBottomTabNavigator<BCSCQRCoreTabParams>()
  const theme = useTheme()
  const { TabTheme } = theme
  const { t } = useTranslation()
  const navigation = useNavigation<StackNavigationProp<BCSCMainStackParams>>()
  const { isActivelyVerified, isExpired } = useCardStatus()
  const { isAvailable: isServerAvailable } = useServerStatus()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { developerModeEnabled } = usePreferences()
  const defaultStackOptions = useDefaultStackOptions(theme)

  const styles = StyleSheet.create({
    tabBarIcon: {
      flex: 1,
    },
  })

  /**
   * Redirects away from the PairingCode tab when there is a server outage.
   *
   * @returns Whether a redirect was made so the caller can decide to `preventDefault()`
   */
  const redirectFromPairingCodeTab = useCallback((): boolean => {
    if (isServerAvailable && isActivelyVerified) {
      return false
    }

    navigation.navigate(BCSCScreens.QRCore, { screen: BCSCQRCoreScreens.Scanner })

    if (!isServerAvailable) {
      logger.debug('[QRCoreStack] Server unavailable, redirecting to ServiceOutage screen')
      navigation.navigate(BCSCModals.ServiceOutage, {})
    } else if (isExpired) {
      logger.debug('[QRCoreStack] User is not actively verified, redirecting to ReverifyAccount screen')
      navigation.navigate(BCSCScreens.ReverifyAccount, { isExpired: true })
    } else {
      logger.debug('[QRCoreStack] User is not actively verified, redirecting to VerifyPrompt screen')
      navigation.navigate(BCSCScreens.MainVerifyPrompt)
    }

    return true
  }, [isServerAvailable, isActivelyVerified, isExpired, logger, navigation])

  return (
    <>
      <Tab.Navigator
        screenListeners={({ route }) => ({
          focus: () => {
            if (route.name === BCSCQRCoreScreens.PairingCode) {
              redirectFromPairingCodeTab()
            }
          },
          tabPress: (event) => {
            if (route.name === BCSCQRCoreScreens.PairingCode && redirectFromPairingCodeTab()) {
              event.preventDefault()
            }
          },
        })}
        sceneContainerStyle={TAB_SCENE_CONTAINER_STYLE}
        screenOptions={{
          // Bifold's defaults supply the header title: capped at the theme font ceiling and shrunk to fit
          // on one line. Without them the tab header falls back to React Navigation's own title, which
          // follows the raw OS font scale and is cut off at large sizes.
          ...defaultStackOptions,
          unmountOnBlur: false,
          lazy: true,
          tabBarStyle: TabTheme.tabBarStyle,
          tabBarActiveTintColor: TabTheme.tabBarActiveTintColor,
          tabBarInactiveTintColor: TabTheme.tabBarInactiveTintColor,
          // Show the header's own (native) shadow. TabHeader draws no drop-shadow caster,
          // so this native shadow — tuned via HEADER_SHADOW — is the single header shadow.
          // On Android it needs the `sceneContainerStyle` above.
          headerShadowVisible: true,
          header: createTabHeader,
          headerTitleAlign: 'center',
          headerTitleContainerStyle: DEFAULT_HEADER_TITLE_CONTAINER_STYLE,
          headerLeft: createQRBackButton(),
        }}
      >
        <Tab.Screen
          name={BCSCQRCoreScreens.Scanner}
          component={QRScannerScreen}
          options={{
            title: t('Scan.ScanQRCode'),
            tabBarIconStyle: styles.tabBarIcon,
            tabBarIcon: createTabBarIcon(t('Scan.ScanQRCode'), 'qrcode-scan'),
            tabBarShowLabel: false,
            tabBarAccessibilityLabel: t('Scan.ScanQRCode'),
            tabBarTestID: testIdWithKey(TestIds.main.qrCore.scannerTab),
            headerRight: createFloatingHelpMenuButton({
              webViewScreen: BCSCScreens.MainWebView,
              learnMoreUrl: HelpCentreUrl.COMPUTER_LOGIN,
            }),
          }}
        />
        {developerModeEnabled ? (
          <Tab.Screen
            name={BCSCQRCoreScreens.Display}
            component={ScopedQRDisplay}
            options={{
              title: t('Scan.MyQRCode'),
              tabBarIconStyle: styles.tabBarIcon,
              tabBarIcon: createTabBarIcon(t('Scan.MyQRCode'), 'qrcode'),
              tabBarShowLabel: false,
              tabBarAccessibilityLabel: t('Scan.MyQRCode'),
              tabBarTestID: testIdWithKey(TestIds.main.qrCore.displayTab),
            }}
          />
        ) : null}
        <Tab.Screen
          name={BCSCQRCoreScreens.PairingCode}
          component={ManualPairing}
          options={{
            title: t('BCSC.ManualPairing.TabTitle'),
            tabBarIconStyle: styles.tabBarIcon,
            tabBarIcon: createTabBarIcon(t('BCSC.ManualPairing.TabTitle'), 'import'),
            tabBarShowLabel: false,
            tabBarAccessibilityLabel: t('BCSC.ManualPairing.TabTitle'),
            tabBarTestID: testIdWithKey(TestIds.main.qrCore.pairingCodeTab),
            headerRight: createFloatingHelpMenuButton({
              webViewScreen: BCSCScreens.MainWebView,
              learnMoreUrl: HelpCentreUrl.COMPUTER_LOGIN,
            }),
          }}
        />
      </Tab.Navigator>
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: TabTheme.tabBarSecondaryBackgroundColor }} />
    </>
  )
}

export default QRCoreStack
