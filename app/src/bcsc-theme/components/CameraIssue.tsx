import { ThemedText, useTheme } from '@bifold/core'
import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'
import Icon from 'react-native-vector-icons/MaterialCommunityIcons'

export enum CameraIssueType {
  NoDevice = 'NoDevice',
  NoScanDevice = 'NoScanDevice',
  GeneralError = 'GeneralError',
  PermissionFailed = 'PermissionFailed',
}

interface CameraIssueContentProps {
  title: string
  description: string
}

// Only NoDevice needs to know which camera is missing
type CameraIssueProps =
  | { type: CameraIssueType.NoDevice; device: 'front' | 'back' }
  | { type: Exclude<CameraIssueType, CameraIssueType.NoDevice> }

/**
 * A React component that displays a camera issue message with an icon, title, and description.
 */
const CameraIssueContent = (props: CameraIssueContentProps) => {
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

/**
 * Shows the camera issue for `type` in place of the camera.
 */
export const CameraIssue = (props: CameraIssueProps) => {
  const { t } = useTranslation()

  switch (props.type) {
    case CameraIssueType.NoDevice:
      return (
        <CameraIssueContent
          title={t('BCSC.CameraDisclosure.NoCameraAvailable', { device: props.device })}
          description={t('BCSC.CameraDisclosure.NoCameraAvailableDescription', { device: props.device })}
        />
      )
    case CameraIssueType.PermissionFailed:
      return (
        <CameraIssueContent
          title={t('BCSC.CameraDisclosure.RequestFailedTitle')}
          description={t('BCSC.CameraDisclosure.RequestFailedDescription')}
        />
      )
    case CameraIssueType.NoScanDevice:
      return (
        <CameraIssueContent
          title={t('BCSC.Scan.CameraMissingTitle')}
          description={t('BCSC.Scan.CameraMissingDescription')}
        />
      )
    case CameraIssueType.GeneralError:
    default:
      return (
        <CameraIssueContent
          title={t('BCSC.CameraDisclosure.Error')}
          description={t('BCSC.CameraDisclosure.ErrorMessage')}
        />
      )
  }
}
