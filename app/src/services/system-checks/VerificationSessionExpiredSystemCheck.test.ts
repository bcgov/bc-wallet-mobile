import { BCSCModals } from '@/bcsc-theme/types/navigators'
import { AppError } from '@/errors/appError'
import { ErrorRegistry } from '@/errors/errorRegistry'
import {
  getPendingDeviceCodeExpiry,
  VerificationSessionExpiredSystemCheck,
} from '@/services/system-checks/VerificationSessionExpiredSystemCheck'
import { MockLogger } from '@bifold/core'
import { AxiosError } from 'axios'
import { getAuthorizationRequest } from 'react-native-bcsc-core'

const makeUtils = () => ({
  dispatch: jest.fn(),
  translation: jest.fn() as any,
  logger: new MockLogger(),
})

/** An evidence API failure as the API client throws it: an AppError around the axios error. */
const iasError = (definition: Parameters<typeof AppError.fromErrorDefinition>[0], status?: number) =>
  AppError.fromErrorDefinition(definition, {
    cause: new AxiosError(
      'Request failed',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      status ? ({ status } as any) : undefined
    ),
    track: false,
  })

describe('VerificationSessionExpiredSystemCheck', () => {
  const now = new Date('2026-06-16T00:00:00.000Z')
  const lapsedExpiry = new Date(now.getTime() - 60_000)
  const notVerified = () => false

  describe('runCheck', () => {
    it('returns true when there is no pending device_code', async () => {
      const getExpiry = jest.fn().mockResolvedValue(null)
      const check = new VerificationSessionExpiredSystemCheck(
        getExpiry,
        undefined,
        notVerified,
        {} as any,
        makeUtils(),
        now
      )

      await expect(check.runCheck()).resolves.toBe(true)
    })

    it('returns true without asking IAS while the stored deadline holds', async () => {
      const getExpiry = jest.fn().mockResolvedValue(new Date(now.getTime() + 60_000))
      const requestWithDeviceCode = jest.fn()
      const check = new VerificationSessionExpiredSystemCheck(
        getExpiry,
        requestWithDeviceCode,
        notVerified,
        {} as any,
        makeUtils(),
        now
      )

      await expect(check.runCheck()).resolves.toBe(true)
      expect(requestWithDeviceCode).not.toHaveBeenCalled()
    })

    it('returns false when the stored deadline has passed and there is no request to ask IAS with', async () => {
      const getExpiry = jest.fn().mockResolvedValue(lapsedExpiry)
      const check = new VerificationSessionExpiredSystemCheck(
        getExpiry,
        undefined,
        notVerified,
        {} as any,
        makeUtils(),
        now
      )

      await expect(check.runCheck()).resolves.toBe(false)
    })

    it('returns true (non-blocking) when the expiry lookup throws', async () => {
      const getExpiry = jest.fn().mockRejectedValue(new Error('native read failed'))
      const check = new VerificationSessionExpiredSystemCheck(
        getExpiry,
        undefined,
        notVerified,
        {} as any,
        makeUtils(),
        now
      )

      await expect(check.runCheck()).resolves.toBe(true)
    })

    describe('once the stored deadline has passed', () => {
      const checkAnswering = (requestWithDeviceCode: () => Promise<unknown>, isDeviceVerifiedByIas = notVerified) =>
        new VerificationSessionExpiredSystemCheck(
          jest.fn().mockResolvedValue(lapsedExpiry),
          requestWithDeviceCode,
          isDeviceVerifiedByIas,
          {} as any,
          makeUtils(),
          now
        )

      it('returns true when IAS still accepts the device code', async () => {
        const check = checkAnswering(jest.fn().mockResolvedValue({ status: 'verified' }))

        await expect(check.runCheck()).resolves.toBe(true)
      })

      it('returns false when IAS refuses the device code', async () => {
        const check = checkAnswering(jest.fn().mockRejectedValue(iasError(ErrorRegistry.UNAUTHORIZED, 401)))

        await expect(check.runCheck()).resolves.toBe(false)
      })

      it('returns true when IAS refuses a code this device exchanged for its tokens while the request was in flight', async () => {
        let verified = false
        const check = checkAnswering(
          jest.fn(async () => {
            verified = true
            throw iasError(ErrorRegistry.UNAUTHORIZED, 401)
          }),
          () => verified
        )

        await expect(check.runCheck()).resolves.toBe(true)
      })

      it.each([
        ['a 401 that blames the device clock', iasError(ErrorRegistry.CLOCK_SKEW_ERROR, 401)],
        ['no connection', iasError(ErrorRegistry.NO_INTERNET)],
        ['a server error', iasError(ErrorRegistry.SERVER_ERROR, 500)],
        ['a request that was never sent', new Error('No account found. Please register first.')],
      ])('returns true when IAS answers with %s', async (_answer, error) => {
        const check = checkAnswering(jest.fn().mockRejectedValue(error))

        await expect(check.runCheck()).resolves.toBe(true)
      })
    })
  })

  describe('onFail', () => {
    it('navigates to the VerificationSessionExpired modal', () => {
      const navigate = jest.fn()
      const check = new VerificationSessionExpiredSystemCheck(
        jest.fn().mockResolvedValue(null),
        undefined,
        notVerified,
        { navigate } as any,
        makeUtils(),
        now
      )

      check.onFail()

      expect(navigate).toHaveBeenCalledWith(BCSCModals.VerificationSessionExpired)
    })
  })
})

describe('getPendingDeviceCodeExpiry', () => {
  beforeEach(() => {
    jest.mocked(getAuthorizationRequest).mockReset()
  })

  it('returns null when there is no authorization request', async () => {
    jest.mocked(getAuthorizationRequest).mockResolvedValue(null)

    await expect(getPendingDeviceCodeExpiry()).resolves.toBeNull()
  })

  it('returns null when the authorization request has no device code', async () => {
    jest.mocked(getAuthorizationRequest).mockResolvedValue({ expiry: 1_700_000_000 } as any)

    await expect(getPendingDeviceCodeExpiry()).resolves.toBeNull()
  })

  it('returns null when the authorization request has no expiry', async () => {
    jest.mocked(getAuthorizationRequest).mockResolvedValue({ deviceCode: 'device-code' } as any)

    await expect(getPendingDeviceCodeExpiry()).resolves.toBeNull()
  })

  it('converts the Unix-seconds expiry to a Date when a device code is present', async () => {
    jest.mocked(getAuthorizationRequest).mockResolvedValue({ deviceCode: 'device-code', expiry: 1_700_000_000 } as any)

    await expect(getPendingDeviceCodeExpiry()).resolves.toEqual(new Date(1_700_000_000 * 1000))
  })
})
