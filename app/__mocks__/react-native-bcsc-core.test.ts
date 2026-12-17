import * as mock from 'react-native-bcsc-core'

const real = jest.requireActual<Record<string, unknown>>('react-native-bcsc-core')

describe('react-native-bcsc-core mock', () => {
  const constants = Object.entries(real).filter(([, value]) => typeof value !== 'function')

  it.each(constants.map(([name]) => name))('takes %s from the real package', (name) => {
    expect((mock as Record<string, unknown>)[name]).toBe(real[name])
  })

  it('keeps native functions mocked', () => {
    expect(jest.isMockFunction(mock.getToken)).toBe(true)
    expect(jest.isMockFunction(mock.getKeyPair)).toBe(true)
  })

  describe('helpers', () => {
    it('isBcscNativeError is a mock that wraps the real check', () => {
      expect(jest.isMockFunction(mock.isBcscNativeError)).toBe(true)
      expect(mock.isBcscNativeError(Object.assign(new Error('x'), { code: 'E_KEY_ERROR' }))).toBe(true)
      expect(mock.isBcscNativeError(new Error('x'))).toBe(false)
    })

    it('isAccountRegistered is a mock that wraps the real check', () => {
      expect(jest.isMockFunction(mock.isAccountRegistered)).toBe(true)
      expect(mock.isAccountRegistered({ clientID: 'abc' } as never)).toBe(true)
      expect(mock.isAccountRegistered(null)).toBe(false)
    })
  })
})
