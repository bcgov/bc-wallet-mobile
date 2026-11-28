import { Platform } from 'react-native'
import { beginBackgroundTask, endBackgroundTask } from 'react-native-bcsc-core'

/**
 * Holds iOS background time while `work` runs, so a request in flight survives the app being sent to the
 * background. Never changes the outcome of `work`. Android and a refused grant run `work` untouched.
 */
export const withBackgroundTime = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  if (Platform.OS !== 'ios') {
    return work()
  }

  // Not awaited, so a slow bridge never delays the request. A grant that lands after `work` settled is
  // still released below.
  const taskId = beginBackgroundTask(name).catch(() => null)

  try {
    return await work()
  } finally {
    const id = await taskId
    if (id !== null) {
      await endBackgroundTask(id).catch(() => undefined)
    }
  }
}
