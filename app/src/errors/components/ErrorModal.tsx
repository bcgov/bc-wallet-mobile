import { AppEventCode } from '@/events/appEventCode'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { reportProblem } from '@/utils/logger'
import { useTheme } from '@bifold/core'
import React, { useCallback, useMemo } from 'react'
import { Modal, Pressable, StyleSheet } from 'react-native'
import type { AppError } from '../appError'
import { ErrorInfoCard } from './ErrorInfoCard'

const ANALYTICS_REPORT_THIS_PROBLEM_LABEL = 'Report this problem'

export interface ErrorModalAction {
  text: string
  onPress: () => void
  style?: 'default' | 'destructive'
}

/** Inline link appended to the end of the modal description. Pressing it dismisses the modal first. */
export interface ErrorModalDescriptionLink {
  text: string
  onPress: () => void
}

export interface ErrorModalPayload {
  title: string
  description: string
  error: AppError
  installId?: string // Optional install ID for error reporting
  sessionId?: number // Optional remote logging session ID
}

export interface BCSCErrorModalProps {
  payload: ErrorModalPayload | null
  errorKey: number
  onDismiss: () => void
  action?: ErrorModalAction
  enableReport?: boolean
  enableDetails?: boolean
  descriptionLink?: ErrorModalDescriptionLink
}

/**
 * Custom error modal replacing Bifold's ErrorModal for full control
 * over styling and Snowplow analytics "Report" behavior.
 *
 * Rendered by ErrorAlertProvider and driven by its state — no event
 * emitters or listeners involved.
 */
export const BCSCErrorModal: React.FC<BCSCErrorModalProps> = ({
  payload,
  errorKey,
  onDismiss,
  action,
  enableReport = true,
  enableDetails = true,
  descriptionLink,
}) => {
  const { ColorPalette } = useTheme()

  /**
   * Handler for "Report this problem" action in the error modal.
   * Tracks the event in analytics and sends a report to the logger (Loki Grafana) with error details.
   *
   * @returns the reference code the user can share with support, or undefined if there is no error
   */
  const handleReport = useCallback((): string | undefined => {
    if (!payload) {
      return
    }

    Analytics.trackAlertActionEvent(payload.error.appEvent as AppEventCode, ANALYTICS_REPORT_THIS_PROBLEM_LABEL)

    return reportProblem({
      title: payload.title,
      description: payload.description,
      code: payload.error.statusCode,
      error: payload.error,
      installId: payload.installId,
      sessionId: payload.sessionId,
    })
  }, [payload])

  const overlayStyle = useMemo(
    () =>
      StyleSheet.create({
        overlay: {
          flex: 1,
          backgroundColor: ColorPalette.notification.popupOverlay,
          justifyContent: 'center',
          alignItems: 'center',
        },
      }),
    [ColorPalette]
  )

  if (!payload) {
    return null
  }

  return (
    <Modal visible={Boolean(payload)} transparent animationType="fade" onRequestClose={onDismiss}>
      {/* Allow presses outside of the modal to dismiss it */}
      <Pressable onPress={onDismiss} style={overlayStyle.overlay} accessible={false} importantForAccessibility="no">
        {/* Prevent presses inside the modal from propagating to the overlay */}
        <Pressable onPress={(e) => e.stopPropagation()} accessible={false} importantForAccessibility="no">
          <ErrorInfoCard
            key={errorKey}
            title={payload.title}
            description={payload.description}
            message={payload.error.fullMessage}
            code={payload.error.statusCode}
            onDismiss={onDismiss}
            onReport={handleReport}
            action={action}
            enableReport={enableReport}
            enableDetails={enableDetails}
            descriptionLink={descriptionLink}
          />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
