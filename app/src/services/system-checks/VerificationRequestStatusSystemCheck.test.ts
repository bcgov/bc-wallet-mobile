import { AppEventCode } from '@/events/appEventCode'
import { VerificationRequestStatusSystemCheck } from '@/services/system-checks/VerificationRequestStatusSystemCheck'
import { runSystemChecks, SystemCheckUtils } from '@/services/system-checks/system-checks'
import { mockAppError } from '@mocks/helpers/error'

const makeUtils = (): SystemCheckUtils => ({
  dispatch: jest.fn(),
  translation: jest.fn() as any,
  logger: { warn: jest.fn(), error: jest.fn() } as any,
})

const makeStatus = (status: string, status_message?: string) => jest.fn().mockResolvedValue({ status, status_message })
const makeCheckDeviceCodeStatus = () => jest.fn().mockResolvedValue(undefined)

describe('VerificationRequestStatusSystemCheck', () => {
  describe('runCheck', () => {
    it('returns false when status is pending', async () => {
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('pending'),
        makeCheckDeviceCodeStatus(),
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).resolves.toBe(false)
    })

    it('returns false when status is cancelled', async () => {
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('cancelled'),
        makeCheckDeviceCodeStatus(),
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).resolves.toBe(false)
    })

    it('does not exchange the device code when status is pending or cancelled', async () => {
      const checkDeviceCodeStatus = makeCheckDeviceCodeStatus()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('pending'),
        checkDeviceCodeStatus,
        jest.fn(),
        makeUtils()
      )

      await check.runCheck()

      expect(checkDeviceCodeStatus).not.toHaveBeenCalled()
    })

    it('returns true when status is verified', async () => {
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('verified'),
        makeCheckDeviceCodeStatus(),
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).resolves.toBe(true)
    })

    it('exchanges the device code for real tokens when status is verified', async () => {
      const checkDeviceCodeStatus = makeCheckDeviceCodeStatus()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('verified'),
        checkDeviceCodeStatus,
        jest.fn(),
        makeUtils()
      )

      await check.runCheck()

      expect(checkDeviceCodeStatus).toHaveBeenCalledTimes(1)
    })

    it('propagates a device code exchange failure instead of reporting success', async () => {
      const checkDeviceCodeStatus = jest.fn().mockRejectedValue(new Error('token exchange failed'))
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('verified'),
        checkDeviceCodeStatus,
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).rejects.toThrow('token exchange failed')
    })

    it.each([AppEventCode.AUTHORIZATION_PENDING, AppEventCode.VERIFY_NOT_COMPLETE])(
      'returns false for an unrecognised status when the exchange rejects with %s',
      async (code) => {
        const checkDeviceCodeStatus = jest.fn().mockRejectedValue(mockAppError(code))
        const utils = makeUtils()
        const check = new VerificationRequestStatusSystemCheck(
          makeStatus('expired'),
          checkDeviceCodeStatus,
          jest.fn(),
          utils
        )

        await expect(check.runCheck()).resolves.toBe(false)
        expect(checkDeviceCodeStatus).toHaveBeenCalledTimes(1)
        expect(utils.logger.warn).toHaveBeenCalledWith(
          expect.stringContaining("Unrecognised verification status 'expired'")
        )
      }
    )

    it('returns true for an unrecognised status when the exchange resolves', async () => {
      const checkDeviceCodeStatus = makeCheckDeviceCodeStatus()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('expired'),
        checkDeviceCodeStatus,
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).resolves.toBe(true)
      expect(checkDeviceCodeStatus).toHaveBeenCalledTimes(1)
    })

    it('rejects for an unrecognised status when the exchange fails with ALREADY_VERIFIED', async () => {
      const error = mockAppError(AppEventCode.ALREADY_VERIFIED)
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('expired'),
        jest.fn().mockRejectedValue(error),
        jest.fn(),
        makeUtils()
      )

      await expect(check.runCheck()).rejects.toBe(error)
    })
  })

  describe('onFail', () => {
    it.each([
      ['pending', 'Waiting for review'],
      ['cancelled', 'Review was cancelled'],
      ['pending', undefined],
    ])('records the captured %s status and message %s once', async (status, message) => {
      const utils = makeUtils()
      const record = jest.fn()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus(status, message),
        makeCheckDeviceCodeStatus(),
        record,
        utils
      )

      await check.runCheck()
      check.onFail()

      expect(record).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledWith(status, message)
      expect(utils.dispatch).not.toHaveBeenCalled()
    })

    it('leaves the stored status untouched after an unrecognised status', async () => {
      const utils = makeUtils()
      const record = jest.fn()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('expired'),
        jest.fn().mockRejectedValue(mockAppError(AppEventCode.AUTHORIZATION_PENDING)),
        record,
        utils
      )

      await check.runCheck()
      check.onFail()

      expect(record).not.toHaveBeenCalled()
      expect(utils.dispatch).not.toHaveBeenCalled()
    })
  })

  describe('onSuccess', () => {
    it('records verified once, same as the push notification path', async () => {
      const utils = makeUtils()
      const record = jest.fn()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('verified'),
        makeCheckDeviceCodeStatus(),
        record,
        utils
      )

      await check.runCheck()
      check.onSuccess()

      expect(record).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledWith('verified')
      expect(utils.dispatch).not.toHaveBeenCalled()
    })

    it('records verified when the exchange confirmed an unrecognised status', async () => {
      const utils = makeUtils()
      const record = jest.fn()
      const check = new VerificationRequestStatusSystemCheck(
        makeStatus('expired'),
        makeCheckDeviceCodeStatus(),
        record,
        utils
      )

      await expect(runSystemChecks([check], utils.logger)).resolves.toEqual([true])

      expect(record).toHaveBeenCalledTimes(1)
      expect(record).toHaveBeenCalledWith('verified')
      expect(utils.dispatch).not.toHaveBeenCalled()
    })
  })
})
