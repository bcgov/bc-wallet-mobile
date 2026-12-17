import { TOKENS, useServices } from '@bifold/core'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Automatically requests a permission once on mount if not already granted.
 * Ensures the permission is only requested once per component lifecycle.
 * Returns a loading state to prevent UI flicker during permission requests.
 *
 * @param hasPermission - Whether the permission is currently granted
 * @param requestPermission - Function to request the permission
 * @param enabled - Optional flag to delay the permission request (useful for sequencing multiple permissions)
 * @returns `isLoading` - true while the permission request is pending; `requestFailed` - true when the
 *   request threw rather than being answered, so the user never denied anything
 *
 * @example
 * Single permission:
 * ```tsx
 * const { hasPermission, requestPermission } = useCameraPermission()
 * const { isLoading, requestFailed } = useAutoRequestPermission(hasPermission, requestPermission)
 *
 * if (isLoading) return <LoadingScreen />
 * if (requestFailed) return <CameraIssue type={CameraIssueType.PermissionFailed} />
 * if (!hasPermission) return <PermissionDisabled permissionType="camera" />
 * ```
 *
 * @example
 * Multiple permissions (sequenced to avoid dialog conflicts):
 * ```tsx
 * const { isLoading: isCameraLoading } = useAutoRequestPermission(hasCameraPermission, requestCameraPermission)
 * const { isLoading: isMicLoading } = useAutoRequestPermission(hasMicPermission, requestMicPermission, !isCameraLoading)
 *
 * if (isCameraLoading || isMicLoading) return null
 * if (!hasCameraPermission || !hasMicPermission) return <PermissionDisabled />
 * ```
 */
export const useAutoRequestPermission = (
  hasPermission: boolean,
  requestPermission: () => Promise<boolean>,
  enabled: boolean = true
): { isLoading: boolean; requestFailed: boolean } => {
  const [logger] = useServices([TOKENS.UTIL_LOGGER])
  const hasRequested = useRef(false)
  const [isLoading, setIsLoading] = useState(!hasPermission)
  const [requestFailed, setRequestFailed] = useState(false)

  const request = useCallback(async () => {
    setIsLoading(true)
    setRequestFailed(false)
    try {
      await requestPermission()
    } catch (error) {
      logger.error('[useAutoRequestPermission] Permission request failed', error as Error)
      setRequestFailed(true)
    } finally {
      setIsLoading(false)
    }
  }, [requestPermission, logger])

  useEffect(() => {
    if (!enabled) {
      return
    }
    if (!hasPermission && !hasRequested.current) {
      hasRequested.current = true
      void request()
    } else if (hasPermission) {
      setIsLoading(false)
      setRequestFailed(false)
    }
  }, [hasPermission, request, enabled])

  return { isLoading, requestFailed }
}
