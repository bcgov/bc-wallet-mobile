import { selectAccountFlags } from '@/bcsc-theme/state/account-flags/selectors'
import { BCSCSecureState, BCState, initialState } from '@/store'

const stateWith = (bcscSecure: Partial<BCSCSecureState>): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectAccountFlags', () => {
  it('reads the saved flags', () => {
    const flags = selectAccountFlags(
      stateWith({
        emailAddress: 'user@example.com',
        isEmailVerified: true,
        userSkippedEmailVerification: true,
        userSubmittedVerificationVideo: true,
      })
    )

    expect(flags).toEqual({
      emailAddress: 'user@example.com',
      isEmailVerified: true,
      userSkippedEmailVerification: true,
      userSubmittedVerificationVideo: true,
    })
  })

  it('reads a flag that was never saved as off', () => {
    const flags = selectAccountFlags(stateWith({}))

    expect(flags).toEqual({
      emailAddress: undefined,
      isEmailVerified: false,
      userSkippedEmailVerification: false,
      userSubmittedVerificationVideo: false,
    })
  })
})
