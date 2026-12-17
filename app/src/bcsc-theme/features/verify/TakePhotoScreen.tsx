import { CameraPermissionFailedIssue } from '@/bcsc-theme/components/CameraIssue'
import MaskedCamera from '@/bcsc-theme/components/MaskedCamera'
import { PermissionDisabled } from '@/bcsc-theme/components/PermissionDisabled'
import { useSelfiePhotoOutput } from '@/bcsc-theme/components/utils/camera-output'
import { LoadingScreen } from '@/bcsc-theme/contexts/BCSCLoadingContext'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { Spacing } from '@/bcwallet-theme/theme'
import { useAutoRequestPermission } from '@/hooks/useAutoRequestPermission'
import { MaskType, ScreenWrapper, useTheme } from '@bifold/core'
import { RouteProp } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { useTranslation } from 'react-i18next'
import { useCameraPermission } from 'react-native-vision-camera'

type PhotoInstructionsScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.TakePhoto>
  route: RouteProp<BCSCVerifyStackParams, BCSCScreens.TakePhoto>
}

const TakePhotoScreen = ({ navigation, route }: PhotoInstructionsScreenProps) => {
  const { t } = useTranslation()
  const { hasPermission, requestPermission } = useCameraPermission()
  const { ColorPalette } = useTheme()
  const photoOutput = useSelfiePhotoOutput()
  const handlePhotoTaken = async (path: string) => {
    navigation.navigate(BCSCScreens.PhotoReview, {
      photoPath: path,
      forLiveCall: route.params.forLiveCall,
    })
  }

  const { isLoading, requestFailed } = useAutoRequestPermission(hasPermission, requestPermission)

  if (isLoading) {
    return <LoadingScreen />
  }

  if (requestFailed) {
    return <CameraPermissionFailedIssue />
  }

  if (!hasPermission) {
    return <PermissionDisabled permissionType="camera" headerPadding={true} />
  }

  return (
    <ScreenWrapper padded={false} scrollable={false} edges={['top']}>
      <MaskedCamera
        navigation={navigation}
        cameraFace="front"
        cameraInstructions={t('BCSC.SendVideo.TakePhoto.CameraInstructions')}
        maskType={MaskType.OVAL}
        maskLineColor={ColorPalette.brand.highlight}
        onPhotoTaken={handlePhotoTaken}
        photoOutput={photoOutput}
        maskLineWidth={Spacing.xs}
        maskOverlayOpacity={0.6}
      />
    </ScreenWrapper>
  )
}

export default TakePhotoScreen
