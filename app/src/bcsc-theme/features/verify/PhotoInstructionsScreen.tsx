import { ControlContainer } from '@/bcsc-theme/components/ControlContainer'
import { MinimumFreeStorageMb, useEnsureFreeStorage } from '@/bcsc-theme/hooks/useEnsureFreeStorage'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import BulletPointList from '@/components/BulletPointList'
import { TestIds } from '@/test-ids/registry'
import WhiteHandHoldingPhone from '@assets/img/white-hand-holding-phone.svg'
import {
  Button,
  ButtonType,
  ScreenWrapper,
  testIdWithKey,
  ThemedText,
  usePreventDoublePress,
  useTheme,
} from '@bifold/core'
import { RouteProp } from '@react-navigation/native'
import { StackNavigationProp } from '@react-navigation/stack'
import { a11yLabel } from '@utils/accessibility'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { StyleSheet } from 'react-native'

type PhotoInstructionsScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.PhotoInstructions>
  route: RouteProp<BCSCVerifyStackParams, BCSCScreens.PhotoInstructions>
}

const PhotoInstructionsScreen = ({ navigation, route }: PhotoInstructionsScreenProps) => {
  const { forLiveCall } = route.params
  const { Spacing } = useTheme()
  const { t } = useTranslation()
  const { preventDoublePress } = usePreventDoublePress()
  const ensureFreeStorage = useEnsureFreeStorage()

  const styles = StyleSheet.create({
    image: {
      width: '100%',
      height: 250,
    },
  })

  const handleTakePhotoPress = useCallback(async () => {
    const hasFreeStorage = await ensureFreeStorage(MinimumFreeStorageMb.SMALL)
    if (!hasFreeStorage) {
      return
    }

    navigation.navigate(BCSCScreens.TakePhoto, {
      deviceSide: 'front',
      cameraInstructions: '',
      cameraLabel: '',
      forLiveCall,
    })
  }, [ensureFreeStorage, forLiveCall, navigation])

  const controls = (
    <ControlContainer>
      <Button
        buttonType={ButtonType.Primary}
        title={t('BCSC.PhotoInstructions.TakePhoto')}
        onPress={preventDoublePress(handleTakePhotoPress)}
        testID={testIdWithKey(TestIds.verify.photoInstructions.takePhoto)}
        accessibilityLabel={a11yLabel(t('BCSC.PhotoInstructions.TakePhotoAccessibilityLabel'))}
      />
    </ControlContainer>
  )

  return (
    <ScreenWrapper
      controls={controls}
      scrollViewContainerStyle={{ gap: Spacing.lg, padding: Spacing.lg }}
      edges={['bottom', 'left', 'right']}
      padded={false}
    >
      <WhiteHandHoldingPhone style={styles.image} height={styles.image.height} width={styles.image.width} />
      <ThemedText variant={'headingFour'}>{t('BCSC.PhotoInstructions.Heading')}</ThemedText>
      <BulletPointList
        translationKeys={[
          t('BCSC.PhotoInstructions.Bullet1'),
          t('BCSC.PhotoInstructions.Bullet2'),
          t('BCSC.PhotoInstructions.Bullet3'),
          t('BCSC.PhotoInstructions.Bullet4'),
        ]}
      />
    </ScreenWrapper>
  )
}

export default PhotoInstructionsScreen
