import { isTransientRequestError } from '@/bcsc-theme/utils/axios-error-utils'
import { retryAsync } from '@/bcsc-theme/utils/retry'
import { waitForConnection } from '@/bcsc-theme/utils/wait-for-connection'

const UPLOAD_ATTEMPTS = 3
const UPLOAD_RETRY_DELAY_MS = 2 * 1000 // 2 seconds
const OFFLINE_WAIT_MS = 5 * 1000 // 5 seconds

/**
 * Results of uploads that finished, keyed by upload, so Try again sends only what didn't finish. Module level, so
 * every UploadingScreen shares it; cleared whenever the media is discarded.
 */
const finishedUploads = new Map<string, unknown>()

/**
 * Runs an upload with retries, or returns its saved result if it already finished.
 *
 * @param requestId - The verification request the upload belongs to, so a new request never reuses old results.
 * @param key - Stable ID for the upload within the request, e.g. its sha256 or upload URI.
 * @param upload - Sends the request; skipped when the upload already has a result.
 * @param isCancelled - Stops further attempts once it returns `true`.
 * @returns The upload's result.
 */
export const uploadOnce = async <T>(
  requestId: string,
  key: string,
  upload: () => Promise<T>,
  isCancelled: () => boolean
): Promise<T> => {
  const cacheKey = `${requestId}:${key}`

  if (finishedUploads.has(cacheKey)) {
    return finishedUploads.get(cacheKey) as T
  }

  const result = await withUploadRetry(upload, isCancelled)
  // A cancel clears the cache; saving afterwards would leak this result into the next submit
  if (!isCancelled()) {
    finishedUploads.set(cacheKey, result)
  }
  return result
}

/**
 * Like `Promise.all`, but waits for every upload to settle first, so none is left running after a failure.
 *
 * @param uploads - The uploads to wait for.
 * @returns Each upload's result, in order.
 */
export const allUploads = async <T extends readonly unknown[]>(uploads: readonly [...T]) => {
  // Let every upload finish first, so none is still running when a failure is reported
  await Promise.allSettled(uploads)
  // All settled: resolves with the results, or rejects with the first failure
  return Promise.all(uploads)
}

/** Forgets every finished upload. Call whenever the media is discarded. */
export const clearFinishedUploads = () => {
  finishedUploads.clear()
}

/**
 * Retries a request on transient errors, waiting for a connection between attempts.
 *
 * @param request - Sends the request; called once per attempt.
 * @param isCancelled - Checked before every attempt.
 * @returns The first successful result.
 */
const withUploadRetry = <T>(request: () => Promise<T>, isCancelled: () => boolean) =>
  retryAsync(
    async () => {
      if (isCancelled()) {
        throw new Error('Upload cancelled')
      }
      return request()
    },
    {
      attempts: UPLOAD_ATTEMPTS,
      retryDelayMs: UPLOAD_RETRY_DELAY_MS,
      shouldRetry: (error) => !isCancelled() && isTransientRequestError(error),
      onRetry: async () => {
        // Wait for a network connection before retrying (or until the timeout passes)
        await waitForConnection(OFFLINE_WAIT_MS)
      },
    }
  )
