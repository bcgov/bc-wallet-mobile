import { BCState, initialState } from '@/store'
import { selectDeviceCodes } from './selectors'

const deadline = new Date('2026-12-15T23:59:59Z')

const stateWith = (bcscSecure: Partial<BCState['bcscSecure']>): BCState => ({
  ...initialState,
  bcscSecure: { ...initialState.bcscSecure, ...bcscSecure },
})

describe('selectDeviceCodes', () => {
  it('reads the saved codes and their deadline from the store', () => {
    const state = stateWith({ deviceCode: 'device-code-1', userCode: '12345678', deviceCodeExpiresAt: deadline })

    expect(selectDeviceCodes(state)).toEqual({
      deviceCode: 'device-code-1',
      userCode: '12345678',
      deviceCodeExpiresAt: deadline,
    })
  })

  it('returns each code as undefined when none is saved', () => {
    expect(selectDeviceCodes(initialState)).toEqual({
      deviceCode: undefined,
      userCode: undefined,
      deviceCodeExpiresAt: undefined,
    })
  })
})
