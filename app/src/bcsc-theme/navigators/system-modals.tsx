import { createStackNavigator } from '@react-navigation/stack'
import { TFunction } from 'i18next'
import React from 'react'
import { createFloatingHelpMenuButton, FloatingHelpMenuButtonOptions } from '../components/FloatingHelpMenuHeaderButton'
import { ClockSkew } from '../features/modal/ClockSkew'
import { InternetDisconnected } from '../features/modal/InternetDisconnected'
import { MandatoryUpdate } from '../features/modal/MandatoryUpdate'
import { BCSCModals, BCSCSystemModalParams } from '../types/navigators'
import { getDefaultModalOptions } from './stack-utils'

const Stack = createStackNavigator<BCSCSystemModalParams>()

/**
 * The modals a system check can raise in any phase. Every phase stack registers them.
 *
 * Call it among the stack's screens rather than rendering it as a component: a navigator reads its children
 * itself and accepts only screens and groups.
 *
 * @param t - Translates the modals' titles.
 * @param webViewScreen - The phase stack's web view route, which the clock modal's help menu opens.
 * @returns A group for the phase stack's navigator.
 */
export const renderSystemModals = (
  t: TFunction,
  webViewScreen: FloatingHelpMenuButtonOptions['webViewScreen']
): React.ReactElement => (
  <Stack.Group screenOptions={{ ...getDefaultModalOptions(t('BCSC.Title')), gestureEnabled: false }}>
    <Stack.Screen name={BCSCModals.InternetDisconnected} component={InternetDisconnected} />
    <Stack.Screen name={BCSCModals.MandatoryUpdate} component={MandatoryUpdate} />
    <Stack.Screen
      name={BCSCModals.ClockSkew}
      component={ClockSkew}
      options={{ title: '', headerRight: createFloatingHelpMenuButton({ webViewScreen }) }}
    />
  </Stack.Group>
)
