import { WaitingScreenContent } from '@/bcsc-theme/components/WaitingScreenContent'
import { Button, ButtonType } from '@bifold/core'
import { ComponentProps, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { View } from 'react-native'

const CANCEL_DELAY_MS = 10000

type CancellableWaitingScreenProps = Omit<
  ComponentProps<typeof WaitingScreenContent>,
  'controls' | 'supportingMessage'
> & {
  onCancel: () => void | Promise<void>
  cancelTestID: string
  cancelDelayMs?: number
  delayedMessage?: string
  /** Shown above Cancel as soon as it is set, revealing Cancel with it. */
  retry?: { title: string; testID: string; onPress: () => void | Promise<void> }
}

export const CancellableWaitingScreen = ({
  onCancel,
  cancelTestID,
  delayedMessage,
  cancelDelayMs = CANCEL_DELAY_MS,
  retry,
  ...contentProps
}: CancellableWaitingScreenProps) => {
  const { t } = useTranslation()
  const [delayReached, setDelayReached] = useState(false)
  const cancelledRef = useRef(false)
  const [cancelled, setCancelled] = useState(false)
  const retryingRef = useRef(false)
  const [retrying, setRetrying] = useState(false)
  const showControls = delayReached || Boolean(retry)

  useEffect(() => {
    const timeout = setTimeout(() => setDelayReached(true), cancelDelayMs)
    return () => clearTimeout(timeout)
  }, [cancelDelayMs])

  // Latches for good: cancel navigates away, and a second tap during the transition would run it twice.
  const handleCancel = useCallback(async () => {
    if (cancelledRef.current) {
      return
    }
    cancelledRef.current = true
    setCancelled(true)
    await onCancel()
  }, [onCancel])

  // Same guard as cancel, released when the retry settles; cancel stays available while it runs.
  const handleRetry = useCallback(async () => {
    if (retryingRef.current || cancelledRef.current || !retry) {
      return
    }
    retryingRef.current = true
    setRetrying(true)
    try {
      await retry.onPress()
    } finally {
      retryingRef.current = false
      setRetrying(false)
    }
  }, [retry])

  // Reserve space so revealing Cancel does not shift the waiting layout (#4513, #4585).
  const controls = (
    <View
      style={{ opacity: showControls ? 1 : 0, gap: 16 }}
      pointerEvents={showControls ? 'auto' : 'none'}
      accessibilityElementsHidden={!showControls}
      importantForAccessibility={showControls ? 'auto' : 'no-hide-descendants'}
    >
      {retry && (
        <Button
          buttonType={ButtonType.Primary}
          onPress={handleRetry}
          disabled={retrying || cancelled}
          title={retry.title}
          accessibilityLabel={retry.title}
          testID={retry.testID}
        />
      )}
      <Button
        buttonType={ButtonType.Secondary}
        onPress={handleCancel}
        disabled={!showControls || cancelled}
        title={t('Global.Cancel')}
        accessibilityLabel={t('Global.Cancel')}
        testID={cancelTestID}
      />
    </View>
  )

  return (
    <WaitingScreenContent
      {...contentProps}
      supportingMessage={delayReached ? delayedMessage : undefined}
      controls={controls}
    />
  )
}
