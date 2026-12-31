jest.mock('react-native-bcsc-core', () => ({
  getAllKeys: jest.fn(),
}))

import { KeyRotationSystemCheck } from '@/services/system-checks/KeyRotationSystemCheck'
import { runSystemChecks, SystemCheckStrategy } from '@/services/system-checks/system-checks'
import { MockLogger } from '@bifold/core'
import { Platform } from 'react-native'
import { getAllKeys } from 'react-native-bcsc-core'

const mockedGetAllKeys = getAllKeys as jest.MockedFunction<typeof getAllKeys>

const makeUtils = () => ({
  dispatch: jest.fn(),
  translation: jest.fn() as any,
  logger: new MockLogger(),
})

const recordKeyRotationAttempt = jest.fn()

const NOW = Date.parse('2026-08-21T00:00:00.000Z')
const originalOS = Platform.OS

describe('KeyRotationSystemCheck', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(NOW)
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
    // jest.restoreAllMocks() does not undo Object.defineProperty overrides of Platform.OS.
    Object.defineProperty(Platform, 'OS', { get: () => originalOS })
  })

  describe('runCheck', () => {
    it('passes (skips) when the registration update already ran this launch', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      const check = new KeyRotationSystemCheck(() => true, undefined, rotate, recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
      expect(mockedGetAllKeys).not.toHaveBeenCalled()
    })

    it('proceeds past the deferral when the registration update did not run this launch', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      mockedGetAllKeys.mockResolvedValue([])
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      await check.runCheck()

      expect(mockedGetAllKeys).toHaveBeenCalled()
    })

    it('passes (skips) when the last attempt is within the retry backoff window', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      // 3 days ago — inside the 7-day backoff.
      const lastAttempt = new Date(NOW - 3 * 24 * 60 * 60 * 1000).toISOString()
      const check = new KeyRotationSystemCheck(() => false, lastAttempt, rotate, recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
      expect(mockedGetAllKeys).not.toHaveBeenCalled()
    })

    it('proceeds to the age check when the last attempt is older than the backoff window', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      // 8 days ago — outside the 7-day backoff.
      const lastAttempt = new Date(NOW - 8 * 24 * 60 * 60 * 1000).toISOString()
      mockedGetAllKeys.mockResolvedValue([])
      const check = new KeyRotationSystemCheck(() => false, lastAttempt, rotate, recordKeyRotationAttempt, utils)

      await check.runCheck()

      expect(mockedGetAllKeys).toHaveBeenCalled()
    })

    it.each([
      { when: 'one millisecond short of 7 days ago', elapsedMs: 7 * 24 * 60 * 60 * 1000 - 1, skips: true },
      { when: 'exactly 7 days ago', elapsedMs: 7 * 24 * 60 * 60 * 1000, skips: false },
    ])('for an overdue key last attempted $when, skips: $skips', async ({ elapsedMs, skips }) => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: NOW - 400 * 24 * 60 * 60 * 1000 } as any])
      const lastAttempt = new Date(NOW - elapsedMs).toISOString()
      const check = new KeyRotationSystemCheck(
        () => false,
        lastAttempt,
        jest.fn(),
        recordKeyRotationAttempt,
        makeUtils()
      )

      expect(await check.runCheck()).toBe(skips)
    })

    it('passes (skips) when getAllKeys throws', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      mockedGetAllKeys.mockRejectedValue(new Error('keystore unavailable'))
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('passes (skips) when the keystore is empty', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      mockedGetAllKeys.mockResolvedValue([])
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('passes (skips) when the newest key has no created timestamp', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1' } as any])
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('passes at 364 days old (iOS, seconds)', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios' })
      const createdSeconds = (NOW - 364 * 24 * 60 * 60 * 1000) / 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdSeconds } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('fails at 366 days old (iOS, seconds)', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios' })
      const createdSeconds = (NOW - 366 * 24 * 60 * 60 * 1000) / 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdSeconds } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(false)
    })

    it('passes at 364 days old (Android, ms)', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      const createdMs = NOW - 364 * 24 * 60 * 60 * 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdMs } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('fails at 366 days old (Android, ms)', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      const createdMs = NOW - 366 * 24 * 60 * 60 * 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdMs } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(false)
    })

    it('locks the strict-less-than semantics at the exact 365.0-day boundary (Android, ms)', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      const createdMs = NOW - 365 * 24 * 60 * 60 * 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdMs } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(false)
    })

    it('picks the newest key among several when computing age', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([
        { id: 'rsa1', created: NOW - 500 * 24 * 60 * 60 * 1000 } as any, // old, but not newest
        { id: 'rsa2', created: NOW - 10 * 24 * 60 * 60 * 1000 } as any, // newest, well within threshold
      ])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
    })

    it('does not latch rotation off when the last attempt is future-dated', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      const lastAttempt = new Date(NOW + 3 * 24 * 60 * 60 * 1000).toISOString()
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: NOW - 400 * 24 * 60 * 60 * 1000 } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, lastAttempt, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(false)
      expect(mockedGetAllKeys).toHaveBeenCalled()
      expect(utils.logger.warn).toHaveBeenCalled()
    })

    it('ignores a last attempt that is not a readable date', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: NOW - 400 * 24 * 60 * 60 * 1000 } as any])
      const check = new KeyRotationSystemCheck(
        () => false,
        'not-a-date',
        jest.fn(),
        recordKeyRotationAttempt,
        makeUtils()
      )

      expect(await check.runCheck()).toBe(false)
    })

    it('ignores a sibling with no created timestamp and rotates based on the remaining usable key', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([
        { id: 'old', created: NOW - 400 * 24 * 60 * 60 * 1000 } as any,
        { id: 'untracked-no-ts' } as any,
      ])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(false)
      expect(utils.logger.warn).toHaveBeenCalledWith(expect.stringContaining("ignoring key 'untracked-no-ts'"))
    })

    it('ignores a sibling with created: 0 and passes based on the remaining usable key', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([
        { id: 'rsa2', created: NOW - 10 * 24 * 60 * 60 * 1000 } as any,
        { id: 'rsa3', created: 0 } as any,
      ])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
      expect(utils.logger.warn).toHaveBeenCalledWith(expect.stringContaining("ignoring key 'rsa3'"))
    })

    it('skips when the only key has created: 0 rather than reading it as an epoch-1970 key', async () => {
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: 0 } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
      expect(utils.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('no local key has a usable created timestamp')
      )
    })

    it('skips when every key lacks a usable created timestamp', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android' })
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: 0 } as any, { id: 'rsa2' } as any])
      const utils = makeUtils()
      const check = new KeyRotationSystemCheck(() => false, undefined, jest.fn(), recordKeyRotationAttempt, utils)

      expect(await check.runCheck()).toBe(true)
      expect(utils.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('no local key has a usable created timestamp')
      )
    })
  })

  describe('onFail', () => {
    it('records one attempt before calling rotate()', async () => {
      const utils = makeUtils()
      const callOrder: string[] = []
      recordKeyRotationAttempt.mockImplementationOnce(() => callOrder.push('record'))
      const rotate = jest.fn().mockImplementation(async () => {
        callOrder.push('rotate')
        return { status: 'rotated', confirmed: true }
      })
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      await check.onFail()

      expect(callOrder).toEqual(['record', 'rotate'])
    })

    it('skips rotation and the attempt stamp when the registration update ran after runCheck', async () => {
      const utils = makeUtils()
      const rotate = jest.fn()
      let registeredThisLaunch = false
      const check = new KeyRotationSystemCheck(
        () => registeredThisLaunch,
        undefined,
        rotate,
        recordKeyRotationAttempt,
        utils
      )

      // runSystemChecks evaluates runCheck() first, then the registration check's onFail flips the flag
      registeredThisLaunch = true
      await check.onFail()

      expect(rotate).not.toHaveBeenCalled()
      expect(recordKeyRotationAttempt).not.toHaveBeenCalled()
    })

    it('swallows a rejecting rotate() without throwing', async () => {
      const utils = makeUtils()
      const rotate = jest.fn().mockRejectedValue(new Error('rotation blew up'))
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      await expect(check.onFail()).resolves.toBeUndefined()
      expect(utils.logger.error).toHaveBeenCalled()
      expect(recordKeyRotationAttempt).toHaveBeenCalledTimes(1)
    })

    it('has recorded the attempt while the rotation is still running, so an interrupted one backs off', () => {
      const rotate = jest.fn(() => new Promise<never>(() => {}))
      const check = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, makeUtils())

      void check.onFail()

      expect(rotate).toHaveBeenCalledTimes(1)
      expect(recordKeyRotationAttempt).toHaveBeenCalledTimes(1)
    })
  })

  describe('with runSystemChecks', () => {
    it('does not rotate an overdue key after the preceding registration check updated it', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios' })
      const createdSeconds = (NOW - 366 * 24 * 60 * 60 * 1000) / 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdSeconds } as any])
      const utils = makeUtils()
      const rotate = jest.fn()
      let registeredThisLaunch = false
      const registrationCheck: SystemCheckStrategy = {
        runCheck: () => false,
        onFail: async () => {
          registeredThisLaunch = true
        },
      }
      const rotationCheck = new KeyRotationSystemCheck(
        () => registeredThisLaunch,
        undefined,
        rotate,
        recordKeyRotationAttempt,
        utils
      )

      await runSystemChecks([registrationCheck, rotationCheck])

      expect(rotate).not.toHaveBeenCalled()
      expect(recordKeyRotationAttempt).not.toHaveBeenCalled()
    })

    it('rotates an overdue key when the registration check had nothing to update', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios' })
      const createdSeconds = (NOW - 366 * 24 * 60 * 60 * 1000) / 1000
      mockedGetAllKeys.mockResolvedValue([{ id: 'rsa1', created: createdSeconds } as any])
      const utils = makeUtils()
      const rotate = jest.fn().mockResolvedValue({ status: 'rotated', confirmed: true })
      const registrationCheck: SystemCheckStrategy = { runCheck: () => true, onFail: jest.fn() }
      const rotationCheck = new KeyRotationSystemCheck(() => false, undefined, rotate, recordKeyRotationAttempt, utils)

      await runSystemChecks([registrationCheck, rotationCheck])

      expect(rotate).toHaveBeenCalledTimes(1)
    })
  })
})
