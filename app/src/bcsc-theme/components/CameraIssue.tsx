import { ThemedText, useTheme } from '@bifold/core'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'

export enum CameraIssueType {
  CAMERA_MISSING = 'camera_missing',
  CAMERA_ERROR = 'camera_error',
}

interface CameraIssueProps {
  title: string
  description: string
}

/**
 * A React component that displays a camera issue message with an icon, title, and description.
 */
export const CameraIssue = (props: CameraIssueProps) => {
  const { ColorPalette, Spacing } = useTheme()

  const styles = StyleSheet.create({
    cameraErrorBlock: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      alignItems: 'center',
      backgroundColor: ColorPalette.grayscale.black,
    },
    instructionText: {
      color: ColorPalette.grayscale.white,
      textAlign: 'center',
      fontSize: 20,
      fontWeight: '700',
    },
    instructionSubText: {
      color: ColorPalette.grayscale.white,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '400',
    },
    icon: {
      marginBottom: Spacing.sm,
    },
  })

  return (
    <View style={styles.cameraErrorBlock}>
      <Icon name={'camera-off-outline'} size={80} color={ColorPalette.grayscale.white} style={styles.icon} />
      <ThemedText style={styles.instructionText}>{props.title}</ThemedText>
      <ThemedText style={styles.instructionSubText}>{props.description}</ThemedText>
    </View>
  )
}

/** Shown in place of the camera when asking for camera access threw, so the user never denied it. */
export const CameraPermissionFailedIssue = () => {
  const { t } = useTranslation()
  return (
    <CameraIssue
      title={t('BCSC.CameraDisclosure.RequestFailedTitle')}
      description={t('BCSC.CameraDisclosure.RequestFailedDescription')}
    />
  )
}
