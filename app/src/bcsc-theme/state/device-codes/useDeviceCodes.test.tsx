import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { scheduleVerificationReminders } from '@/services/notifications/verificationReminders'
import { BCSCSecureState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { getAuthorizationRequest, NativeAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

jest.mock('@/services/notifications/verificationReminders', () => ({
  scheduleVerificationReminders: jest.fn(),
  cancelVerificationReminders: jest.fn(),
}))

// Saving a deadline formats it for the reminder copy, which needs a real locale; other keys pass through
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'BCSC.LocaleStringFormat' ? 'en-CA' : key),
    i18n: { language: 'en' },
  }),
}))

const deadline = new Date('2026-12-15T23:59:59Z')

const renderWithDeviceCodes = (codes: Partial<BCSCSecureState> = {}) =>
  renderHook(() => useDeviceCodes(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...codes } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useDeviceCodes', () => {
  it('returns the saved device codes', () => {
    const { result } = renderWithDeviceCodes({
      deviceCode: 'device-code-1',
      userCode: '12345678',
      deviceCodeExpiresAt: deadline,
    })

    expect(result.current.deviceCode).toBe('device-code-1')
    expect(result.current.userCode).toBe('12345678')
    expect(result.current.deviceCodeExpiresAt).toEqual(deadline)
  })

  it('returns no device codes when none are saved', () => {
    const { result } = renderWithDeviceCodes()

    expect(result.current.deviceCode).toBeUndefined()
    expect(result.current.userCode).toBeUndefined()
    expect(result.current.deviceCodeExpiresAt).toBeUndefined()
  })

  it('returns the new codes once they are saved', async () => {
    const { result } = renderWithDeviceCodes()

    await act(async () => {
      await result.current.updateDeviceCodes({
        deviceCode: 'device-code-2',
        userCode: '87654321',
        deviceCodeExpiresAt: deadline,
      })
    })

    expect(result.current.deviceCode).toBe('device-code-2')
    expect(result.current.userCode).toBe('87654321')
    expect(result.current.deviceCodeExpiresAt).toEqual(deadline)
  })

  it('moves only the deadline when a save carries nothing else', async () => {
    const laterDeadline = new Date('2026-12-20T23:59:59Z')
    const { result } = renderWithDeviceCodes({
      deviceCode: 'device-code-1',
      userCode: '12345678',
      deviceCodeExpiresAt: deadline,
    })

    await act(async () => {
      await result.current.updateDeviceCodes({ deviceCodeExpiresAt: laterDeadline })
    })

    expect(result.current.deviceCode).toBe('device-code-1')
    expect(result.current.userCode).toBe('12345678')
    expect(result.current.deviceCodeExpiresAt).toEqual(laterDeadline)
  })

  it('has no device codes once they are cleared', async () => {
    const { result } = renderWithDeviceCodes({
      deviceCode: 'device-code-1',
      userCode: '12345678',
      deviceCodeExpiresAt: deadline,
    })

    await act(async () => {
      await result.current.clearDeviceCodes()
    })

    expect(result.current.deviceCode).toBeUndefined()
    expect(result.current.userCode).toBeUndefined()
    expect(result.current.deviceCodeExpiresAt).toBeUndefined()
  })

  it('clears without an error when no codes are saved', async () => {
    const { result } = renderWithDeviceCodes()

    await act(async () => {
      await expect(result.current.clearDeviceCodes()).resolves.toBeUndefined()
    })

    expect(result.current.deviceCode).toBeUndefined()
  })

  it('rejects a save that storage cannot keep, so the caller can report it', async () => {
    jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithDeviceCodes()

    await act(async () => {
      await expect(
        result.current.updateDeviceCodes({ deviceCode: 'device-code-2', userCode: '87654321' })
      ).rejects.toThrow()
    })
  })

  it('rejects a clear that storage cannot complete, so the caller can report it', async () => {
    jest.mocked(getAuthorizationRequest).mockResolvedValueOnce({ deviceCode: 'device-code-1', userCode: '12345678' })
    jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithDeviceCodes({ deviceCode: 'device-code-1', userCode: '12345678' })

    await act(async () => {
      await expect(result.current.clearDeviceCodes()).rejects.toThrow()
    })
  })

  // Pins what unlock reads back from native storage; goes when the codes move into the store
  describe('native save', () => {
    it('saves the codes into the authorization request unlock reads, with the deadline in seconds', async () => {
      jest.mocked(getAuthorizationRequest).mockResolvedValueOnce({ csn: 'S12345678' } as NativeAuthorizationRequest)
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await result.current.updateDeviceCodes({
          deviceCode: 'device-code-2',
          userCode: '87654321',
          deviceCodeExpiresAt: deadline,
        })
      })

      expect(setAuthorizationRequest).toHaveBeenCalledWith({
        csn: 'S12345678',
        deviceCode: 'device-code-2',
        userCode: '87654321',
        expiry: Math.floor(deadline.getTime() / 1000),
      })
    })

    it('keeps the saved codes when a save carries only the deadline', async () => {
      const laterDeadline = new Date('2026-12-20T23:59:59Z')
      jest
        .mocked(getAuthorizationRequest)
        .mockResolvedValueOnce({ deviceCode: 'device-code-1', userCode: '12345678' } as NativeAuthorizationRequest)
      const { result } = renderWithDeviceCodes({ deviceCode: 'device-code-1', userCode: '12345678' })

      await act(async () => {
        await result.current.updateDeviceCodes({ deviceCodeExpiresAt: laterDeadline })
      })

      expect(setAuthorizationRequest).toHaveBeenCalledWith({
        deviceCode: 'device-code-1',
        userCode: '12345678',
        expiry: Math.floor(laterDeadline.getTime() / 1000),
      })
    })

    it('removes only the codes from the authorization request on a clear', async () => {
      jest.mocked(getAuthorizationRequest).mockResolvedValueOnce({
        deviceCode: 'device-code-1',
        userCode: '12345678',
        expiry: Math.floor(deadline.getTime() / 1000),
        csn: 'S12345678',
      } as NativeAuthorizationRequest)
      const { result } = renderWithDeviceCodes({
        deviceCode: 'device-code-1',
        userCode: '12345678',
        deviceCodeExpiresAt: deadline,
      })

      await act(async () => {
        await result.current.clearDeviceCodes()
      })

      expect(setAuthorizationRequest).toHaveBeenCalledWith({ csn: 'S12345678' })
    })
  })

  describe('"verify by" reminders', () => {
    it('schedules them for a new deadline', async () => {
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await result.current.updateDeviceCodes({ deviceCodeExpiresAt: deadline })
      })

      expect(scheduleVerificationReminders).toHaveBeenCalledWith(
        deadline,
        { title: 'BCSC.VerificationReminder.Title', body: 'BCSC.VerificationReminder.Body' },
        expect.anything()
      )
    })

    it('leaves them alone when a save has no deadline', async () => {
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await result.current.updateDeviceCodes({ deviceCode: 'device-code-2', userCode: '87654321' })
      })

      expect(scheduleVerificationReminders).not.toHaveBeenCalled()
    })

    it('leaves them alone when storage cannot keep the new deadline', async () => {
      jest.mocked(setAuthorizationRequest).mockRejectedValueOnce(new Error('storage unavailable'))
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await expect(result.current.updateDeviceCodes({ deviceCodeExpiresAt: deadline })).rejects.toThrow()
      })

      expect(scheduleVerificationReminders).not.toHaveBeenCalled()
    })

    it('does not wait for them before a save resolves', async () => {
      jest.mocked(scheduleVerificationReminders).mockReturnValueOnce(new Promise(() => {}))
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await expect(result.current.updateDeviceCodes({ deviceCodeExpiresAt: deadline })).resolves.toBeUndefined()
      })

      expect(scheduleVerificationReminders).toHaveBeenCalled()
    })

    it('rejects the save when the deadline cannot be formatted, and schedules nothing', async () => {
      const unformattable = new Date(deadline)
      unformattable.toLocaleString = () => {
        throw new RangeError('unsupported locale')
      }
      const { result } = renderWithDeviceCodes()

      await act(async () => {
        await expect(result.current.updateDeviceCodes({ deviceCodeExpiresAt: unformattable })).rejects.toThrow(
          'unsupported locale'
        )
      })

      expect(scheduleVerificationReminders).not.toHaveBeenCalled()
    })
  })
})
