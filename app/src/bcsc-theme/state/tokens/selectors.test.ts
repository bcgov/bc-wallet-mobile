import { BCState, initialState } from '@/store'
import { selectTokens } from './selectors'

const stateWith = (bcscSecure: Partial<BCState['bcscSecure']>): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectTokens', () => {
  it('reads the saved tokens from the store', () => {
    const state = stateWith({ refreshToken: 'refresh-1', registrationAccessToken: 'registration-1' })

    expect(selectTokens(state)).toEqual({ refreshToken: 'refresh-1', registrationAccessToken: 'registration-1' })
  })

  it('returns each token as undefined when none is saved', () => {
    expect(selectTokens(initialState)).toEqual({ refreshToken: undefined, registrationAccessToken: undefined })
  })
})
