import { useDeveloperSettings } from '@/bcsc-theme/state/developer-settings/useDeveloperSettings'
import { navigationRef } from '@/contexts/NavigationContainerContext'
import { ThemedText, useTheme } from '@bifold/core'
import React, { PropsWithChildren, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { getBaseScreenName } from '../navigators/stack-utils'

const TRIANGLE_SIZE = 90
const DIAGONAL = 1.414 // sqrt(2)
const HALF_DIAGONAL = DIAGONAL / 2
const SHOW_SCREEN_NAME_DELAY_MS = 500

/**
 * Corner triangle naming the IAS environment, shown on every screen outside production.
 *
 * Holding two fingers anywhere shows the current screen's route name in the middle of the screen until
 * they are lifted, so testers can tell which screen they are on.
 */
const NonProdOverlay: React.FC<PropsWithChildren> = ({ children }) => {
  const { environment } = useDeveloperSettings()
  const { Spacing, ColorPalette } = useTheme()
  const [screenName, setScreenName] = useState<string>()

  const envName = environment.name.split(' ')[0].toUpperCase()
  const isProd = envName.includes('PROD') && !envName.includes('PREPROD')

  const showScreenNameGesture = useMemo(
    () =>
      Gesture.LongPress()
        .numberOfPointers(2)
        .minDuration(SHOW_SCREEN_NAME_DELAY_MS)
        // State setters live on the JS thread, not the UI worklet thread
        .runOnJS(true)
        .onStart(() => {
          const route = navigationRef.getCurrentRoute()?.name
          setScreenName(route ? getBaseScreenName(route) : undefined)
        })
        .onFinalize(() => setScreenName(undefined))
        .withTestId('show-screen-name-gesture'),
    []
  )

  const styles = StyleSheet.create({
    root: {
      flex: 1,
    },
    container: {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: TRIANGLE_SIZE,
      height: TRIANGLE_SIZE,
      overflow: 'hidden',
    },
    triangle: {
      position: 'absolute',
      width: TRIANGLE_SIZE * DIAGONAL,
      height: TRIANGLE_SIZE * DIAGONAL,
      bottom: -TRIANGLE_SIZE * HALF_DIAGONAL,
      right: -TRIANGLE_SIZE * HALF_DIAGONAL,
      backgroundColor: '#aeaeae49',
      transform: [{ rotate: '45deg' }],
    },
    text: {
      position: 'absolute',
      fontWeight: 'bold',
      fontSize: 14,
      width: TRIANGLE_SIZE,
      top: TRIANGLE_SIZE / DIAGONAL - Spacing.md,
      right: TRIANGLE_SIZE / DIAGONAL,
      textAlign: 'center',
      transform: [{ rotate: '-90deg' }],
      color: ColorPalette.grayscale.black,
    },
    screenNameContainer: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    screenName: {
      backgroundColor: ColorPalette.grayscale.black,
      color: ColorPalette.grayscale.white,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
    },
  })

  if (isProd) {
    return children
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={showScreenNameGesture}>
        <View style={styles.root}>{children}</View>
      </GestureDetector>

      <View style={styles.container} pointerEvents="none">
        <View style={styles.triangle}>
          <ThemedText style={styles.text} maxFontSizeMultiplier={1}>
            {envName}
          </ThemedText>
        </View>
      </View>

      {screenName ? (
        <View style={styles.screenNameContainer} pointerEvents="none">
          <ThemedText style={styles.screenName} maxFontSizeMultiplier={1}>
            {screenName}
          </ThemedText>
        </View>
      ) : null}
    </GestureHandlerRootView>
  )
}

export default NonProdOverlay
