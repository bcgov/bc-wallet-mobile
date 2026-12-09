import { useDebounce } from '@/hooks/useDebounce'
import { testIdWithKey, ThemedText, useTheme } from '@bifold/core'
import { a11yLabel } from '@utils/accessibility'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'

// Fast presses finish before this, so they never flash a spinner
const SPINNER_DELAY_MS = 500

type VerifyMethodActionButtonProps = {
  style?: ViewStyle
  icon: string
  title: string
  description: string
  /** Stable key for testIdWithKey — never derived from display copy. */
  testIDKey: string
  onPress: () => void
  disabled?: boolean
  loading?: boolean
}

const iconSize = 36

const VerifyMethodActionButton = ({
  style = {},
  title,
  description,
  testIDKey,
  icon,
  onPress,
  disabled = false,
  loading = false,
}: VerifyMethodActionButtonProps) => {
  const { ColorPalette, Spacing } = useTheme()
  const debouncedLoading = useDebounce(loading, SPINNER_DELAY_MS)
  const showSpinner = debouncedLoading && loading

  const styles = StyleSheet.create({
    container: {
      marginBottom: Spacing.md,
      padding: Spacing.md,
      borderWidth: 1,
      borderColor: ColorPalette.grayscale.veryLightGrey,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: ColorPalette.brand.tertiaryBackground,
      borderRadius: Spacing.sm,
      // The loading option stays at full opacity so its spinner reads clearly
      opacity: disabled && !loading ? 0.5 : 1,
      ...style,
    },
    titleContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
      marginBottom: Spacing.sm,
    },
    title: {
      color: ColorPalette.brand.primary,
      marginLeft: Spacing.sm,
    },
    description: {
      flexShrink: 1,
    },
    contentContainer: {
      flex: 1,
      flexShrink: 1,
      minWidth: 0,
    },
    chevronContainer: {
      justifyContent: 'center',
    },
    iconAlignment: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      minWidth: 0,
    },
    iconContainer: {
      width: iconSize,
      height: iconSize,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Spacing.md,
    },
  })

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      disabled={disabled || loading}
      testID={testIdWithKey(testIDKey)}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel(title)}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
    >
      <View style={styles.iconAlignment}>
        <View style={styles.iconContainer}>
          {showSpinner ? (
            <ActivityIndicator color={ColorPalette.brand.headerText} size={iconSize} />
          ) : (
            <Icon name={icon} size={iconSize} color={ColorPalette.brand.headerText} />
          )}
        </View>
        <View style={styles.contentContainer}>
          <ThemedText style={{ color: ColorPalette.brand.headerText, fontWeight: 'bold' }}>{title}</ThemedText>
          <ThemedText style={styles.description}>{description}</ThemedText>
        </View>
      </View>
    </TouchableOpacity>
  )
}

export default VerifyMethodActionButton
