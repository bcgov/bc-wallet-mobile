import { useVerificationProgress } from '@/bcsc-theme/state/verification-progress/useVerificationProgress'
import { AccountSetupType, BCSCState, initialState } from '@/store'
import { act, renderHook } from '@testing-library/react-native'
import { PropsWithChildren } from 'react'
import { BasicAppContext } from '../../../../__mocks__/helpers/app'

const renderWithProgress = (progress: Partial<BCSCState> = {}) =>
  renderHook(() => useVerificationProgress(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <BasicAppContext initialStateOverride={{ bcsc: { ...initialState.bcsc, ...progress } }}>
        {children}
      </BasicAppContext>
    ),
  })

describe('useVerificationProgress', () => {
  it('returns the saved progress', () => {
    const { result } = renderWithProgress({
      verificationSkipped: true,
      verificationStarted: true,
      accountSetupType: AccountSetupType.AddAccount,
    })

    expect(result.current.verificationSkipped).toBe(true)
    expect(result.current.verificationStarted).toBe(true)
    expect(result.current.accountSetupType).toBe(AccountSetupType.AddAccount)
  })

  it('reports an unanswered prompt, no started verification and no setup type when none are saved', () => {
    const { result } = renderWithProgress({
      verificationSkipped: undefined,
      verificationStarted: undefined,
      accountSetupType: undefined,
    })

    expect(result.current.verificationSkipped).toBeUndefined()
    expect(result.current.verificationStarted).toBe(false)
    expect(result.current.accountSetupType).toBeUndefined()
  })

  it('returns the prompt answer once it is saved', () => {
    const { result } = renderWithProgress({ verificationSkipped: undefined })

    act(() => result.current.updateVerificationSkipped(false))
    expect(result.current.verificationSkipped).toBe(false)

    act(() => result.current.updateVerificationSkipped(true))
    expect(result.current.verificationSkipped).toBe(true)
  })

  it('returns verification as started once it is saved, and not once it is cleared', () => {
    const { result } = renderWithProgress({ verificationStarted: undefined })

    act(() => result.current.updateVerificationStarted(true))
    expect(result.current.verificationStarted).toBe(true)

    act(() => result.current.updateVerificationStarted(false))
    expect(result.current.verificationStarted).toBe(false)
  })

  it('returns the chosen setup type, and none once it is cleared', () => {
    const { result } = renderWithProgress({ accountSetupType: undefined })

    act(() => result.current.updateAccountSetupType(AccountSetupType.TransferAccount))
    expect(result.current.accountSetupType).toBe(AccountSetupType.TransferAccount)

    act(() => result.current.updateAccountSetupType(undefined))
    expect(result.current.accountSetupType).toBeUndefined()
  })
})
