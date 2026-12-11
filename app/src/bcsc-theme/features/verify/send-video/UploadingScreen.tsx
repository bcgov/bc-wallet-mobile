import { CancellableWaitingScreen } from '@/bcsc-theme/features/verify/components/CancellableWaitingScreen'
import { BCSCScreens, BCSCVerifyStackParams } from '@/bcsc-theme/types/navigators'
import { TestIds } from '@/test-ids/registry'
import { testIdWithKey } from '@bifold/core'
import { StackNavigationProp } from '@react-navigation/stack'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import useEvidenceUploadModel from './useEvidenceUploadModel'

type UploadingScreenProps = {
  navigation: StackNavigationProp<BCSCVerifyStackParams, BCSCScreens.EvidenceUploading>
}

const UploadingScreen = ({ navigation }: UploadingScreenProps) => {
  const { handleSend, handleCancel, canRetry, uploadMessage, progressPercent } = useEvidenceUploadModel(navigation)
  const { t } = useTranslation()

  useEffect(() => {
    void handleSend()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Start once on entry; store updates must not resubmit evidence.
  }, [])

  return (
    <CancellableWaitingScreen
      message={
        canRetry
          ? t('BCSC.SendVideo.UploadProgress.UploadInterrupted')
          : t('BCSC.SendVideo.UploadProgress.UploadingInformation')
      }
      statusMessage={uploadMessage}
      progressPercent={progressPercent}
      testIDKey={TestIds.verify.evidenceUploading.screen}
      onCancel={handleCancel}
      cancelTestID={testIdWithKey(TestIds.verify.evidenceUploading.cancelUpload)}
      retry={
        canRetry
          ? {
              title: t('BCSC.SendVideo.UploadProgress.TryAgain'),
              testID: testIdWithKey(TestIds.verify.evidenceUploading.retryUpload),
              onPress: handleSend,
            }
          : undefined
      }
    />
  )
}

export default UploadingScreen
