import { selectVerificationProgress } from '@/bcsc-theme/state/verification-progress/selectors'
import { AccountSetupType, BCSCState, BCState, initialState } from '@/store'

const stateWith = (bcsc: Partial<BCSCState>): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, ...bcsc },
})

describe('selectVerificationProgress', () => {
  it('reads the saved progress', () => {
    const progress = selectVerificationProgress(
      stateWith({
        verificationSkipped: false,
        verificationStarted: true,
        accountSetupType: AccountSetupType.TransferAccount,
      })
    )

    expect(progress).toEqual({
      verificationSkipped: false,
      verificationStarted: true,
      accountSetupType: AccountSetupType.TransferAccount,
    })
  })

  it('reads an unanswered prompt as undefined and unstarted verification as false', () => {
    const progress = selectVerificationProgress(
      stateWith({ verificationSkipped: undefined, verificationStarted: undefined, accountSetupType: undefined })
    )

    expect(progress).toEqual({
      verificationSkipped: undefined,
      verificationStarted: false,
      accountSetupType: undefined,
    })
  })
})
