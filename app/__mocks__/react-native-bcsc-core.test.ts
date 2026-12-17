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

  it.each(['isBcscNativeError', 'isAccountRegistered'] as const)('%s is a mock wrapping the real helper', (name) => {
    const helper = mock[name] as unknown as jest.Mock
    expect(jest.isMockFunction(helper)).toBe(true)
    expect(helper.getMockImplementation()).toBe(real[name])
  })
})
