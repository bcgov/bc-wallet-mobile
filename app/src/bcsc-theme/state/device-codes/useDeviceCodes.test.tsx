import { useDeviceCodes } from '@/bcsc-theme/state/device-codes/useDeviceCodes'
import { BCSCSecureState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { getAuthorizationRequest, setAuthorizationRequest } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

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
})
