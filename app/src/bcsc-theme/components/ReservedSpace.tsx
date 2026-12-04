import { ITextTheme, ThemedText } from '@bifold/core'
import React, { PropsWithChildren } from 'react'
import { StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native'

type ReservedSpaceProps = PropsWithChildren<{
  /** The longest text the slot will show; it sets the height at every width and font scale. */
  reserveFor: string
  variant?: keyof ITextTheme
  textStyle?: StyleProp<TextStyle>
  style?: StyleProp<ViewStyle>
}>

/**
 * Keeps a slot's height fixed whether or not its content shows, so nothing below it moves.
 * The children are drawn over an invisible copy of `reserveFor`.
 */
const ReservedSpace = ({ reserveFor, variant, textStyle, style, children }: ReservedSpaceProps) => (
  <View style={style}>
    <ThemedText
      variant={variant}
      style={[textStyle, styles.hidden]}
      accessibilityElementsHidden
      importantForAccessibility={'no-hide-descendants'}
    >
      {reserveFor}
    </ThemedText>
    <View style={StyleSheet.absoluteFill}>{children}</View>
  </View>
)

const styles = StyleSheet.create({
  hidden: {
    opacity: 0,
  },
})

export default ReservedSpace
