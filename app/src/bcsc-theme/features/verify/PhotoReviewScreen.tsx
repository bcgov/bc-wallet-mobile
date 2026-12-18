import PhotoReview from '@/bcsc-theme/components/PhotoReview'
import { useStepBackWithoutInput } from '@/bcsc-theme/hooks/useStepBackWithoutInput'
import { useVerificationMedia } from '@/bcsc-theme/state/verification-media/useVerificationMedia'
import { useAlerts } from '@/hooks/useAlerts'
import { withAlert } from '@/utils/alert'
import { BCSCScreens, BCSCVerifyStackParams } from '@bcsc-theme/types/navigators'
import { getPhotoMetadata } from '@bcsc-theme/utils/file-info'
import { ScreenWrapper, TOKENS, useServices } from '@bifold/core'
import { CommonActions, RouteProp } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'

type PhotoReviewScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.PhotoReview>
  route: RouteProp<BCSCVerifyStackParams, BCSCScreens.PhotoReview>
}

const PhotoReviewScreen = ({ navigation, route }: PhotoReviewScreenProps) => {
  const { savePhoto } = useVerificationMedia()
  const { photoPath, forLiveCall } = route.params
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const { failedToReadFromLocalStorageAlert } = useAlerts(navigation)

  // The camera is the only way in and always passes the photo it took, so this is a backstop
  useStepBackWithoutInput(!photoPath, {
    report: () => logger.error('[PhotoReview] Opened without a photo path, stepping back to the camera'),
    stepBack: () => navigation.goBack(),
  })

  if (!photoPath) {
    return null
  }

  const onPressUse = async () => {
    try {
      const getPhotoMetadataWithAlert = withAlert(getPhotoMetadata, failedToReadFromLocalStorageAlert)
      const photoMetadata = await getPhotoMetadataWithAlert(photoPath, logger)

      savePhoto({ photoPath, photoMetadata })

      if (forLiveCall) {
        navigation.dispatch(
          CommonActions.reset({
            index: 2,
            routes: [
              { name: BCSCScreens.VerificationMethodSelection },
              { name: BCSCScreens.PhotoInstructions, params: { forLiveCall: true } },
              { name: BCSCScreens.StartCall },
            ],
          })
        )
        return
      }

      navigation.dispatch(
        CommonActions.reset({
          index: 1,
          routes: [{ name: BCSCScreens.VerificationMethodSelection }, { name: BCSCScreens.VideoInstructions }],
        })
      )
    } catch (error) {
      logger.error(`Error saving photo: ${error}`)
    }
  }

  const onPressRetake = () => {
    navigation.goBack()
  }

  return (
    <ScreenWrapper padded={false} scrollable={false} edges={['top', 'left', 'right']}>
      <PhotoReview photoPath={photoPath} onAccept={onPressUse} onRetake={onPressRetake} />
    </ScreenWrapper>
  )
}

export default PhotoReviewScreen
