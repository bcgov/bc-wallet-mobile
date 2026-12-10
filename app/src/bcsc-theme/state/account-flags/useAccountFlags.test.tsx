import { useAccountFlags } from '@/bcsc-theme/state/account-flags/useAccountFlags'
import { BCSC_EMAIL_NOT_PROVIDED } from '@/constants'
import { BCSCSecureState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { setAccountFlags } from 'react-native-bcsc-core'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const renderWithAccountFlags = (flags: Partial<BCSCSecureState> = {}) =>
  renderHook(() => useAccountFlags(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcscSecure: { ...initialState.bcscSecure, ...flags } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useAccountFlags', () => {
  it('returns the saved flags', () => {
    const { result } = renderWithAccountFlags({
      emailAddress: 'user@example.com',
      isEmailVerified: true,
      userSkippedEmailVerification: false,
      userSubmittedVerificationVideo: true,
    })

    expect(result.current.emailAddress).toBe('user@example.com')
    expect(result.current.isEmailVerified).toBe(true)
    expect(result.current.userSkippedEmailVerification).toBe(false)
    expect(result.current.userSubmittedVerificationVideo).toBe(true)
  })

  it('reports no email and every flag off when none are saved', () => {
    const { result } = renderWithAccountFlags()

    expect(result.current.emailAddress).toBeUndefined()
    expect(result.current.isEmailVerified).toBe(false)
    expect(result.current.userSkippedEmailVerification).toBe(false)
    expect(result.current.userSubmittedVerificationVideo).toBe(false)
  })

  it('returns an unverified email once it is saved', async () => {
    const { result } = renderWithAccountFlags()

    await act(async () => {
      await result.current.updateEmail({ emailAddress: 'user@example.com', isEmailVerified: false })
    })

    expect(result.current.emailAddress).toBe('user@example.com')
    expect(result.current.isEmailVerified).toBe(false)
  })

  it('marks the saved email verified once it is confirmed', async () => {
    const { result } = renderWithAccountFlags({ emailAddress: 'user@example.com', isEmailVerified: false })

    await act(async () => {
      await result.current.updateEmail({ emailAddress: 'user@example.com', isEmailVerified: true })
    })

    expect(result.current.emailAddress).toBe('user@example.com')
    expect(result.current.isEmailVerified).toBe(true)
  })

  it('keeps the saved email when a save carries no address', async () => {
    const { result } = renderWithAccountFlags({ emailAddress: 'user@example.com', isEmailVerified: true })

    await act(async () => {
      await result.current.updateEmail({ emailAddress: undefined, isEmailVerified: false })
    })

    expect(result.current.emailAddress).toBe('user@example.com')
    expect(result.current.isEmailVerified).toBe(false)
  })

  it('records that the user skipped the email step, and that they came back to it', async () => {
    const { result } = renderWithAccountFlags()

    await act(async () => {
      await result.current.updateEmail({ emailAddress: BCSC_EMAIL_NOT_PROVIDED, isEmailVerified: true })
      await result.current.updateUserSkippedEmailVerification(true)
    })

    expect(result.current.userSkippedEmailVerification).toBe(true)
    expect(result.current.emailAddress).toBe(BCSC_EMAIL_NOT_PROVIDED)

    await act(async () => {
      await result.current.updateUserSkippedEmailVerification(false)
    })

    expect(result.current.userSkippedEmailVerification).toBe(false)
  })

  it('records that the video was sent, and clears it when the review is cancelled', async () => {
    const { result } = renderWithAccountFlags()

    await act(async () => {
      await result.current.updateUserSubmittedVerificationVideo(true)
    })

    expect(result.current.userSubmittedVerificationVideo).toBe(true)

    await act(async () => {
      await result.current.updateUserSubmittedVerificationVideo(false)
    })

    expect(result.current.userSubmittedVerificationVideo).toBe(false)
  })

  it('leaves the other flags alone when one is saved', async () => {
    const { result } = renderWithAccountFlags({
      emailAddress: 'user@example.com',
      isEmailVerified: true,
      userSkippedEmailVerification: false,
    })

    await act(async () => {
      await result.current.updateUserSubmittedVerificationVideo(true)
    })

    expect(result.current.emailAddress).toBe('user@example.com')
    expect(result.current.isEmailVerified).toBe(true)
    expect(result.current.userSkippedEmailVerification).toBe(false)
  })

  it('rejects an email save that storage cannot keep, so the caller can report it', async () => {
    jest.mocked(setAccountFlags).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithAccountFlags()

    await act(async () => {
      await expect(
        result.current.updateEmail({ emailAddress: 'user@example.com', isEmailVerified: false })
      ).rejects.toThrow()
    })
  })

  it('rejects a flag save that storage cannot keep, so the caller can report it', async () => {
    jest.mocked(setAccountFlags).mockRejectedValueOnce(new Error('storage unavailable'))
    const { result } = renderWithAccountFlags()

    await act(async () => {
      await expect(result.current.updateUserSubmittedVerificationVideo(true)).rejects.toThrow()
    })
  })
})
