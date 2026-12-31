import { selectKeyRotation } from '@/bcsc-theme/state/key-rotation/selectors'
import { BCSCState, BCState, initialState } from '@/store'

const stateWith = (bcsc: Partial<BCSCState>): BCState => ({
  ...initialState,
  bcsc: { ...initialState.bcsc, ...bcsc },
})

describe('selectKeyRotation', () => {
  it('reads the last attempt', () => {
    const rotation = selectKeyRotation(stateWith({ lastKeyRotationAttemptAt: '2026-01-01T00:00:00.000Z' }))

    expect(rotation).toEqual({ lastKeyRotationAttemptAt: '2026-01-01T00:00:00.000Z' })
  })

  it('reads no attempt when none was recorded', () => {
    expect(selectKeyRotation(initialState).lastKeyRotationAttemptAt).toBeUndefined()
  })
})
