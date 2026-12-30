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
})
