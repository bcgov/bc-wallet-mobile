import { BCSCCardProcess } from 'react-native-bcsc-core'
import { CardProcess, toCardProcess, toNativeCardProcess } from './card-process'

describe('CardProcess', () => {
  it('holds the same member names and values as the native enum', () => {
    expect({ ...CardProcess }).toEqual({ ...BCSCCardProcess })
  })
})

describe('toCardProcess', () => {
  it.each(Object.values(BCSCCardProcess))('returns %s as the same process', (stored) => {
    expect(toCardProcess(stored)).toBe(stored)
  })

  it('returns undefined when none is saved', () => {
    expect(toCardProcess(undefined)).toBeUndefined()
  })

  it('passes a process outside the enum through unchanged', () => {
    expect(toCardProcess('Legacy v3 Process' as BCSCCardProcess)).toBe('Legacy v3 Process')
  })
})

describe('toNativeCardProcess', () => {
  it.each(Object.values(CardProcess))('returns %s as the same process', (cardProcess) => {
    expect(toNativeCardProcess(cardProcess)).toBe(cardProcess)
  })

  it.each([null, undefined])('returns undefined for %s', (cleared) => {
    expect(toNativeCardProcess(cleared)).toBeUndefined()
  })

  it('passes a process outside the enum through unchanged', () => {
    expect(toNativeCardProcess('Legacy v3 Process' as CardProcess)).toBe('Legacy v3 Process')
  })
})
