import { navigationRef } from '@/contexts/NavigationContainerContext'
import { BCState } from '@/store'
import { ThemedText, useStore, useTheme } from '@bifold/core'
import React, { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { getBaseScreenName } from '../navigators/stack-utils'

const TRIANGLE_SIZE = 90
const DIAGONAL = 1.414 // sqrt(2)
const HALF_DIAGONAL = DIAGONAL / 2
const SHOW_SCREEN_NAME_DELAY_MS = 500

/**
 * Corner triangle naming the IAS environment, shown on every screen outside production.
 *
 * Holding the triangle shows the current screen's route name in the middle of the screen until it is
 * released, so testers can tell which screen they are on.
 */
const NonProdOverlay: React.FC = () => {
  const [store] = useStore<BCState>()
  const { Spacing, ColorPalette } = useTheme()
  const [screenName, setScreenName] = useState<string>()

  const envName = store.developer.environment.name.split(' ')[0].toUpperCase()
  const isProd = envName.includes('PROD') && !envName.includes('PREPROD')

  const styles = StyleSheet.create({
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
      // Fixed colours so the name reads on light screens and black camera screens
      color: ColorPalette.grayscale.white,
      textShadowColor: ColorPalette.grayscale.black,
      textShadowRadius: 2,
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
    return null
  }

  return (
    <>
      <View style={styles.container} pointerEvents="box-none">
        <Pressable
          style={styles.triangle}
          onLongPress={() => {
            const route = navigationRef.getCurrentRoute()?.name
            setScreenName(route ? getBaseScreenName(route) : undefined)
          }}
          onPressOut={() => setScreenName(undefined)}
          delayLongPress={SHOW_SCREEN_NAME_DELAY_MS}
          accessibilityRole="button"
          hitSlop={0}
        >
          <ThemedText style={styles.text} maxFontSizeMultiplier={1}>
            {envName}
          </ThemedText>
        </Pressable>
      </View>

      {screenName ? (
        <View style={styles.screenNameContainer} pointerEvents="none">
          <ThemedText style={styles.screenName} maxFontSizeMultiplier={1}>
            {screenName}
          </ThemedText>
        </View>
      ) : null}
    </>
  )
}

export default NonProdOverlay
