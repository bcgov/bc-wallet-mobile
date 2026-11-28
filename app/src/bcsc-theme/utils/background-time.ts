import type { RemoteLogger } from '@bifold/remote-logs'
import { Platform } from 'react-native'
import { beginBackgroundTask, endBackgroundTask } from 'react-native-bcsc-core'

// `name` is a fixed label and the native error carries no request data, so this is safe to send to remote logs.
const describeBridgeError = (error: unknown): string => {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown }
  return [code, message].filter((part) => typeof part === 'string' && part).join(': ') || 'unknown error'
}

/**
 * Holds iOS background time while `work` runs, so a request in flight survives the app being sent to the
 * background. Never changes the outcome of `work`. Android and a refused grant run `work` untouched.
 */
export const withBackgroundTime = async <T>(
  logger: Pick<RemoteLogger, 'warn'>,
  name: string,
  work: () => Promise<T>
): Promise<T> => {
  if (Platform.OS !== 'ios') {
    return work()
  }

  // Neither begin nor end is awaited, so the bridge never delays the request or its result.
  const taskId = beginBackgroundTask(name).catch((error) => {
    logger.warn(`[BCSCApiClient] Could not begin background task (${name}): ${describeBridgeError(error)}`)
    return null
  })

  try {
    return await work()
  } finally {
    // A grant that lands after `work` settled is still released.
    void taskId
      .then((id) => (id == null ? undefined : endBackgroundTask(id)))
      .catch((error) => {
        logger.warn(`[BCSCApiClient] Could not end background task (${name}): ${describeBridgeError(error)}`)
      })
  }
}
