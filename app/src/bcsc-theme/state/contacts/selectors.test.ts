import { BCState, initialState } from '@/store'
import { selectContactNames } from './selectors'

const stateWith = (alternateContactNames: Record<string, string>): BCState => ({
  ...initialState,
  preferences: { ...initialState.preferences, alternateContactNames },
})

describe('selectContactNames', () => {
  it('reads the names the user gave their contacts', () => {
    const names = { 'contact-1': 'Alex', 'contact-2': 'Sam' }

    expect(selectContactNames(stateWith(names))).toEqual(names)
  })

  it('reads no names when none is saved', () => {
    const state = stateWith(undefined as never)

    expect(selectContactNames(state)).toEqual({})
  })

  it('returns the same empty record each time when none is saved', () => {
    const state = stateWith(undefined as never)

    expect(selectContactNames(state)).toBe(selectContactNames(state))
  })
})
