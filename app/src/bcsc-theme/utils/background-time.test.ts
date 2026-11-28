import { withBackgroundTime } from '@/bcsc-theme/utils/background-time'
import { Platform } from 'react-native'
import { beginBackgroundTask, endBackgroundTask } from 'react-native-bcsc-core'

jest.mock('react-native-bcsc-core')

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

describe('withBackgroundTime', () => {
  const logger = { warn: jest.fn() }

  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(beginBackgroundTask).mockResolvedValue(7)
    jest.mocked(endBackgroundTask).mockResolvedValue(undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('begins a task, runs the work, then ends the same task', async () => {
    const work = jest.fn().mockResolvedValue('done')

    const result = await withBackgroundTime(logger, 'IAS POST', work)
    await flush()

    expect(result).toBe('done')
    expect(beginBackgroundTask).toHaveBeenCalledWith('IAS POST')
    expect(endBackgroundTask).toHaveBeenCalledTimes(1)
    expect(endBackgroundTask).toHaveBeenCalledWith(7)
  })

  it('starts the work without waiting for the grant', async () => {
    const grant = deferred<number | null>()
    jest.mocked(beginBackgroundTask).mockReturnValue(grant.promise)
    const work = jest.fn().mockResolvedValue('done')

    const pending = withBackgroundTime(logger, 'IAS POST', work)

    expect(work).toHaveBeenCalledTimes(1)
    grant.resolve(3)
    await pending
    await flush()
    expect(endBackgroundTask).toHaveBeenCalledWith(3)
  })

  it('ends the task when the work rejects and rethrows the same error', async () => {
    const error = new Error('boom')

    await expect(withBackgroundTime(logger, 'IAS PUT', () => Promise.reject(error))).rejects.toBe(error)
    await flush()

    expect(endBackgroundTask).toHaveBeenCalledWith(7)
  })

  it('releases a grant that arrives after the work has settled', async () => {
    const grant = deferred<number | null>()
    jest.mocked(beginBackgroundTask).mockReturnValue(grant.promise)

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
    await flush()
    expect(endBackgroundTask).not.toHaveBeenCalled()

    grant.resolve(9)
    await flush()

    expect(endBackgroundTask).toHaveBeenCalledTimes(1)
    expect(endBackgroundTask).toHaveBeenCalledWith(9)
  })

  it('settles the work even when the grant never settles', async () => {
    jest.mocked(beginBackgroundTask).mockReturnValue(new Promise(() => undefined))

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.reject(new Error('boom')))).rejects.toThrow(
      'boom'
    )
  })

  it('settles the work without waiting for the release', async () => {
    jest.mocked(endBackgroundTask).mockReturnValue(new Promise(() => undefined))

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
  })

  it('ends nothing when no task was granted', async () => {
    jest.mocked(beginBackgroundTask).mockResolvedValue(null)

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
    await flush()

    expect(endBackgroundTask).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('ends nothing and logs nothing when the grant resolves undefined', async () => {
    jest.mocked(beginBackgroundTask).mockResolvedValue(undefined as unknown as number | null)

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
    await flush()

    expect(endBackgroundTask).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('logs once, without the request, and leaves the result unchanged when begin rejects', async () => {
    jest.mocked(beginBackgroundTask).mockRejectedValue(Object.assign(new Error('bridge down'), { code: 'E_BEGIN' }))
    const work = deferred<string>()

    const pending = withBackgroundTime(logger, 'IAS POST', () => work.promise)
    // Lets an unguarded begin rejection surface as unhandled before the work settles.
    await flush()
    work.resolve('done')

    await expect(pending).resolves.toBe('done')
    await flush()
    expect(endBackgroundTask).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('IAS POST'))
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('E_BEGIN: bridge down'))
  })

  it('logs once and leaves the result unchanged when end rejects', async () => {
    jest.mocked(endBackgroundTask).mockRejectedValue(Object.assign(new Error('bridge down'), { code: 'E_END' }))

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')
    await flush()

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('IAS POST'))
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('E_END: bridge down'))
  })

  it('keeps the original error when end rejects after the work failed', async () => {
    jest.mocked(endBackgroundTask).mockRejectedValue(new Error('bridge down'))
    const error = new Error('boom')

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.reject(error))).rejects.toBe(error)
    await flush()

    expect(logger.warn).toHaveBeenCalledTimes(1)
  })

  it('makes no native call on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')

    await expect(withBackgroundTime(logger, 'IAS POST', () => Promise.resolve('done'))).resolves.toBe('done')

    expect(beginBackgroundTask).not.toHaveBeenCalled()
    expect(endBackgroundTask).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
