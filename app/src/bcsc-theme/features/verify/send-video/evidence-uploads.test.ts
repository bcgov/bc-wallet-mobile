import { waitForConnection } from '@/bcsc-theme/utils/wait-for-connection'
import { AxiosError } from 'axios'

import { allUploads, clearFinishedUploads, uploadOnce } from './evidence-uploads'

jest.mock('@/bcsc-theme/utils/wait-for-connection', () => ({
  waitForConnection: jest.fn().mockResolvedValue(true),
}))

const REQUEST_ID = 'request-1'
const notCancelled = () => false
const networkError = () => new AxiosError('Network Error', 'ERR_NETWORK')

/** A promise the test settles by hand, to hold an upload in flight. */
const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('evidence-uploads', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    clearFinishedUploads()
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  describe('uploadOnce', () => {
    it('returns the upload result and reuses it for the same request and key', async () => {
      const upload = jest.fn().mockResolvedValue('result')

      await expect(uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)).resolves.toBe('result')
      await expect(uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)).resolves.toBe('result')

      expect(upload).toHaveBeenCalledTimes(1)
    })

    it('runs the upload again for a different key in the same request', async () => {
      const upload = jest.fn().mockResolvedValueOnce('photo').mockResolvedValueOnce('video')

      await uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)
      await expect(uploadOnce(REQUEST_ID, 'video', upload, notCancelled)).resolves.toBe('video')

      expect(upload).toHaveBeenCalledTimes(2)
    })

    it('does not reuse a result from another verification request', async () => {
      // After a factory reset, re-onboarding gets a new request id and must upload its own evidence
      const upload = jest.fn().mockResolvedValueOnce('old account').mockResolvedValueOnce('new account')

      await uploadOnce('old-request', 'additionalEvidence', upload, notCancelled)
      await expect(uploadOnce('new-request', 'additionalEvidence', upload, notCancelled)).resolves.toBe('new account')

      expect(upload).toHaveBeenCalledTimes(2)
    })

    it('retries a transient error, waiting for a connection between attempts', async () => {
      const upload = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValueOnce('result')

      const result = uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)
      await jest.runAllTimersAsync()

      await expect(result).resolves.toBe('result')
      expect(upload).toHaveBeenCalledTimes(2)
      expect(waitForConnection).toHaveBeenCalledTimes(1)
    })

    it('gives up after 3 attempts and caches nothing, so the next call uploads again', async () => {
      const upload = jest.fn().mockRejectedValue(networkError())

      // Caught up front so the rejection isn't unhandled while the timers run
      const result = uploadOnce(REQUEST_ID, 'photo', upload, notCancelled).catch((error: Error) => error)
      await jest.runAllTimersAsync()

      expect(await result).toHaveProperty('message', 'Network Error')
      expect(upload).toHaveBeenCalledTimes(3)

      upload.mockResolvedValueOnce('result')
      await expect(uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)).resolves.toBe('result')
      expect(upload).toHaveBeenCalledTimes(4)
    })

    it('does not retry an error that is not transient', async () => {
      const upload = jest.fn().mockRejectedValue(new Error('Bad request'))

      await expect(uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)).rejects.toThrow('Bad request')

      expect(upload).toHaveBeenCalledTimes(1)
      expect(waitForConnection).not.toHaveBeenCalled()
    })

    it('does not start an upload that is already cancelled', async () => {
      const upload = jest.fn().mockResolvedValue('result')

      await expect(uploadOnce(REQUEST_ID, 'photo', upload, () => true)).rejects.toThrow('Upload cancelled')

      expect(upload).not.toHaveBeenCalled()
    })

    it('stops retrying once cancelled', async () => {
      let cancelled = false
      const upload = jest.fn().mockImplementation(() => {
        cancelled = true
        return Promise.reject(networkError())
      })

      await expect(uploadOnce(REQUEST_ID, 'photo', upload, () => cancelled)).rejects.toThrow('Network Error')

      expect(upload).toHaveBeenCalledTimes(1)
    })

    it('does not cache a result that finishes after a cancel', async () => {
      let cancelled = false
      const pending = deferred<string>()
      const upload = jest.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce('fresh')

      const result = uploadOnce(REQUEST_ID, 'photo', upload, () => cancelled)
      cancelled = true
      clearFinishedUploads()
      pending.resolve('stale')

      await expect(result).resolves.toBe('stale')
      await expect(uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)).resolves.toBe('fresh')
      expect(upload).toHaveBeenCalledTimes(2)
    })
  })

  describe('clearFinishedUploads', () => {
    it('forgets finished uploads, so the next call uploads again', async () => {
      const upload = jest.fn().mockResolvedValue('result')

      await uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)
      clearFinishedUploads()
      await uploadOnce(REQUEST_ID, 'photo', upload, notCancelled)

      expect(upload).toHaveBeenCalledTimes(2)
    })
  })

  describe('allUploads', () => {
    it('resolves with each result in order', async () => {
      await expect(allUploads([Promise.resolve('photo'), Promise.resolve(2)])).resolves.toEqual(['photo', 2])
    })

    it('rejects with the first failure only after every upload has settled', async () => {
      const slow = deferred<string>()
      let settled = false

      const result = allUploads([Promise.reject(new Error('Photo failed')), slow.promise])
        .catch((error: Error) => error)
        .finally(() => {
          settled = true
        })

      // The failed upload alone must not settle the batch while another is still running
      for (let tick = 0; tick < 10; tick++) {
        await Promise.resolve()
      }
      expect(settled).toBe(false)

      slow.resolve('video')
      expect(await result).toHaveProperty('message', 'Photo failed')
      expect(settled).toBe(true)
    })
  })
})
