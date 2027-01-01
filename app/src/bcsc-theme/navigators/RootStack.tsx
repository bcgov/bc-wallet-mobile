import { TOKENS, useDefaultStackOptions, useServices, useTheme } from '@bifold/core'
import { createStackNavigator } from '@react-navigation/stack'
import React, { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { createStandaloneHelpMenuButton } from '../components/FloatingHelpMenuHeaderButton'
import { createStackHeader } from '../components/NavigationHeaders'
import { BCSCAccountProvider } from '../contexts/BCSCAccountContext'
import { BCSCActivityProvider } from '../contexts/BCSCActivityContext'
import { BCSCIdTokenProvider } from '../contexts/BCSCIdTokenContext'
import { LoadingScreen } from '../contexts/BCSCLoadingContext'
import { SystemCheckSessionProvider } from '../contexts/SystemCheckSessionContext'
import BCSCAgentProvider from '../features/agent/BCSCAgentProvider'
import { useFcmService } from '../features/fcm'
import { InvalidEnvironment } from '../features/modal/InvalidEnvironment'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import { useCardStatus } from '../hooks/useCardStatus'
import { useAccountPhase } from '../state/account/useAccountPhase'
import { RootPhase } from '../state/root/root-phase'
import { BCSCModals, BCSCRootStackParams, BCSCScreens, BCSCStacks } from '../types/navigators'
import AuthStack from './AuthStack'
import BCSCMainStack from './MainStack'
import OnboardingStack from './OnboardingStack'
import { useRootStackViewModel } from './useRootStackViewModel'
import VerifyStack from './VerifyStack'

const Root = createStackNavigator<BCSCRootStackParams>()

// Created once: a new component on each render would remount the button and close its open menu
const UpdateHelpMenuButton = createStandaloneHelpMenuButton()

/** The root's only route until state, API client and account are ready. */
const AppStartupLoadingScreen: React.FC = () => {
  const { t } = useTranslation()

  return <LoadingScreen message={t('BCSC.Loading.AppStartup')} />
}

// Keeps FcmViewModel in sync with card expiry so it can drop challenges for expired users, and logs the
// card expiry phase when it changes (rendered once, so one line per change).
// Must live inside BCSCAccountProvider.
const FcmCardExpirySync: React.FC = () => {
  const { isExpired } = useCardStatus()
  const fcmService = useFcmService()
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { phase } = useAccountPhase()

  useEffect(() => {
    fcmService.viewModel.setCardExpired(isExpired)
  }, [isExpired, fcmService.viewModel])

  useEffect(() => {
    logger.info(`[RootStack] Card expiry phase: ${phase}`)
  }, [phase, logger])

  return null
}

/**
 * The root navigator. It registers exactly one route, the current phase's, so a phase change swaps the
 * route and React Navigation animates the swap like a `replace`. Which phase, and how its entry animates,
 * is decided by {@link useRootStackViewModel}; the session providers above the route are enabled for the
 * signed-in phases only.
 */
const BCSCRootStack: React.FC = () => {
  const {
    showInvalidEnvironment,
    phase,
    transition,
    inSession,
    isUnlocked,
    isVerified,
    verifyStackKey,
    showVerifyPrompt,
    onVerifyPromptAnswered,
    registrationLost,
  } = useRootStackViewModel()
  const { t } = useTranslation()
  const defaultStackOptions = useDefaultStackOptions(useTheme())
  // The main stack reads this at mount: a stack the root cuts in shows its wait at once
  const enteredByCut = transition.animationEnabled === false

  // Stands in for the navigator and the session providers alike: no route is reachable until the reset
  if (showInvalidEnvironment) {
    return <InvalidEnvironment />
  }

  // Called rather than rendered as a component: a navigator's children must be Screen, Group or Fragment elements
  const renderPhaseRoute = (): React.ReactElement => {
    switch (phase) {
      case RootPhase.Loading:
        return <Root.Screen name={BCSCScreens.RootLoading} component={AppStartupLoadingScreen} />
      case RootPhase.Update:
        return (
          <Root.Screen
            name={BCSCModals.MandatoryUpdate}
            // The only phase route that is a screen rather than a stack, so the root draws its header
            options={{
              ...defaultStackOptions,
              headerShown: true,
              header: createStackHeader,
              headerShadowVisible: false,
              title: t('BCSC.Title'),
              headerRight: UpdateHelpMenuButton,
            }}
          >
            {() =>
              // Auto-lock runs in the session's routes only. Without it here, a block lifted long after the
              // user walked away would open Home unlocked
              isUnlocked ? (
                <BCSCActivityProvider>
                  <MandatoryUpdate />
                </BCSCActivityProvider>
              ) : (
                <MandatoryUpdate />
              )
            }
          </Root.Screen>
        )
      case RootPhase.Onboarding:
        return <Root.Screen name={BCSCStacks.Onboarding} component={OnboardingStack} />
      case RootPhase.Auth:
        return <Root.Screen name={BCSCStacks.Auth} component={AuthStack} />
      case RootPhase.Recovery:
        return (
          <Root.Screen name={BCSCStacks.Verify}>
            {() => (
              <BCSCActivityProvider>
                <VerifyStack registrationLost={registrationLost} />
              </BCSCActivityProvider>
            )}
          </Root.Screen>
        )
      case RootPhase.Verify:
        // A key change drops the route and registers it afresh, so VerifyStack re-evaluates its first step
        return (
          <Root.Screen name={BCSCStacks.Verify} navigationKey={verifyStackKey}>
            {() => (
              <BCSCActivityProvider>
                <VerifyStack showVerifyPrompt={showVerifyPrompt} onVerifyPromptAnswered={onVerifyPromptAnswered} />
              </BCSCActivityProvider>
            )}
          </Root.Screen>
        )
      case RootPhase.Main:
        return (
          <Root.Screen name={BCSCStacks.Main}>
            {() => (
              <BCSCActivityProvider>
                <FcmCardExpirySync />
                {isVerified ? (
                  <BCSCIdTokenProvider>
                    <BCSCMainStack enteredByCut={enteredByCut} />
                  </BCSCIdTokenProvider>
                ) : (
                  <BCSCMainStack enteredByCut={enteredByCut} />
                )}
              </BCSCActivityProvider>
            )}
          </Root.Screen>
        )
    }
  }

  return (
    <BCSCAgentProvider enabled={inSession}>
      <BCSCAccountProvider enabled={inSession}>
        <SystemCheckSessionProvider enabled={inSession}>
          {/* gestureEnabled stays explicit: its default follows animationEnabled */}
          <Root.Navigator screenOptions={{ headerShown: false, gestureEnabled: false, ...transition }}>
            {renderPhaseRoute()}
          </Root.Navigator>
        </SystemCheckSessionProvider>
      </BCSCAccountProvider>
    </BCSCAgentProvider>
  )
}

export default BCSCRootStack
