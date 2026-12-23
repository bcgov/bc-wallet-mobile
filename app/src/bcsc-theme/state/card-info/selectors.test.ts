import { BCState, initialState } from '@/store'
import { CardProcess } from './card-process'
import { selectCardInfo } from './selectors'

const stateWith = (bcscSecure: Partial<BCState['bcscSecure']>): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectCardInfo', () => {
  it('reads the saved serial, birthdate and card process from the store', () => {
    const birthdate = new Date('1990-05-17T00:00:00Z')
    const state = stateWith({ serial: 'S12345678', birthdate, cardProcess: CardProcess.BCSCPhoto })

    expect(selectCardInfo(state)).toEqual({ serial: 'S12345678', birthdate, cardProcess: CardProcess.BCSCPhoto })
  })

  it('returns each detail as undefined when none is saved', () => {
    expect(selectCardInfo(initialState)).toEqual({ serial: undefined, birthdate: undefined, cardProcess: undefined })
  })
})
