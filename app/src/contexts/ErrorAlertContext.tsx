import { useAppInstall } from '@/bcsc-theme/state/app-install/useAppInstall'
import { AppError } from '@/errors'
import {
  AlertModalPayload,
  BCSCAlertModal,
  ErrorModalAction,
  ErrorModalDescriptionLink,
  ErrorModalPayload,
  ModalPayload,
} from '@/errors/components/AlertModal'
import { AppEventCode } from '@/events/appEventCode'
import { BCState } from '@/store'
import { AlertAction, getDefaultOkAction } from '@/utils/alert'
import { Analytics } from '@/utils/analytics/analytics-singleton'
import { formatBuildHistory } from '@/utils/app-build'
import { appLogger } from '@/utils/logger'
import { useStore } from '@bifold/core'

import { createContext, PropsWithChildren, useCallback, useContext, useMemo, useState } from 'react'

interface ErrorModalOptions {
  action?: ErrorModalAction
  onDismiss?: () => void
  /**
   * Whether to enable the "Report" button in the error modal. Defaults to true.
   */
  enableReport?: boolean
  /**
   * Whether to show the "Show details" toggle with the error code and message. Defaults to true.
   */
  enableDetails?: boolean
  descriptionLink?: ErrorModalDescriptionLink
  // dismissible?: boolean TODO (MD): Future enhancement to make error modals blocking/non-dismissible
}

export interface AlertOptions {
  /** Custom actions/buttons for the alert */
  actions?: AlertAction[]
  /** Optional AlertEvent for analytics tracking */
  event?: AppEventCode
}

export interface ErrorAlertContextType {
  /**
   * Show error via ErrorModal (default display)
   */
  emitErrorModal: (title: string, description: string, error: AppError, options?: ErrorModalOptions) => void

  emitAlert: (title: string, description: string, options?: AlertOptions) => void

  isErrorModalVisible: boolean

  /** True from `emitAlert` until a button closes it, including while an error modal covers it. */
  isAlertVisible: boolean
}

export const ErrorAlertContext = createContext<ErrorAlertContextType | null>(null)

interface ErrorAlertProviderProps extends PropsWithChildren {
  enableReport?: boolean
}

/**
 * ErrorAlertProvider - Unified error and alert handling for BC Wallet
 *
 * Owns the error modal and alert state and renders BCSCAlertModal directly,
 * eliminating the DeviceEventEmitter indirection.
 *
 * Provides a single entry point for:
 * - Error modals and alerts (via BCSCAlertModal, rendered internally, one at a time)
 * - Analytics tracking
 * - Error logging
 *
 */
export const ErrorAlertProvider = ({ children, enableReport = true }: ErrorAlertProviderProps) => {
  const [errorPayload, setErrorPayload] = useState<ErrorModalPayload | null>(null)
  const [errorKey, setErrorKey] = useState(0)
  const [errorModalOptions, setErrorModalOptions] = useState<ErrorModalOptions | null>(null)
  const [alertPayload, setAlertPayload] = useState<AlertModalPayload | null>(null)
  const [store] = useStore<BCState>() // Ensure store is initialized for error handling
  const { installId, buildHistory } = useAppInstall()

  const reportEnabled = errorModalOptions?.enableReport !== false && enableReport !== false

  const emitErrorModal = useCallback(
    (title: string, description: string, error: AppError, options?: ErrorModalOptions): void => {
      setErrorModalOptions(options ?? null)

      Analytics.trackAlertDisplayEvent(error.appEvent)
      error.track()

      appLogger.error(`[${error.code}] Error modal emitted`, {
        title,
        description,
        ...error.toJSON(),
      })

      setErrorPayload({
        title,
        description,
        error,
        installId,
        buildHistory: formatBuildHistory(buildHistory),
        sessionId: store.developer.remoteDebugging.sessionId,
      })
      setErrorKey((prev) => prev + 1)
    },
    [buildHistory, installId, store.developer.remoteDebugging.sessionId]
  )

  const emitAlert = useCallback((title: string, description: string, options?: AlertOptions): void => {
    setAlertPayload({
      title,
      description,
      actions: options?.actions?.length ? options.actions : [getDefaultOkAction()],
      event: options?.event,
    })

    if (options?.event) {
      Analytics.trackAlertDisplayEvent(options.event)
    }
  }, [])

  const dismissAlert = useCallback((): void => {
    setAlertPayload(null)
  }, [])

  const dismissErrorModal = useCallback((): void => {
    setErrorPayload(null)
    setErrorModalOptions(null)
  }, [])

  const value: ErrorAlertContextType = useMemo(
    () => ({
      emitErrorModal,
      emitAlert,
      isErrorModalVisible: Boolean(errorPayload),
      isAlertVisible: Boolean(alertPayload),
    }),
    [emitErrorModal, emitAlert, errorPayload, alertPayload]
  )

  // One popup at a time: an alert waits until the error modal is dismissed
  let modalPayload: ModalPayload | null = null
  if (errorPayload) {
    modalPayload = {
      kind: 'error',
      ...errorPayload,
      action: errorModalOptions?.action,
      enableReport: reportEnabled,
      enableDetails: errorModalOptions?.enableDetails !== false,
      descriptionLink: errorModalOptions?.descriptionLink,
    }
  } else if (alertPayload) {
    modalPayload = { kind: 'alert', ...alertPayload }
  }

  return (
    <ErrorAlertContext.Provider value={value}>
      {children}
      <BCSCAlertModal
        payload={modalPayload}
        errorKey={errorKey}
        onDismiss={errorPayload ? dismissErrorModal : dismissAlert}
      />
    </ErrorAlertContext.Provider>
  )
}

/**
 * Hook to access error and alert functionality
 *
 * @returns Error alert context with members: emitErrorModal, emitAlert, isErrorModalVisible, isAlertVisible
 * @throws Error if used outside of ErrorAlertProvider
 */
export const useErrorAlert = (): ErrorAlertContextType => {
  const context = useContext(ErrorAlertContext)

  if (!context) {
    throw new Error('useErrorAlert must be used within an ErrorAlertProvider')
  }

  return context
}
