import { AccountSecurityMethod } from 'react-native-bcsc-core'
import { SecurityMethod, toNativeSecurityMethod, toSecurityMethod } from './security-method'

describe('SecurityMethod', () => {
  it('holds the same member names and values as the native enum', () => {
    expect({ ...SecurityMethod }).toEqual({ ...AccountSecurityMethod })
  })
})

describe('toSecurityMethod', () => {
  it.each(Object.values(AccountSecurityMethod))('returns %s as the same method', (stored) => {
    expect(toSecurityMethod(stored)).toBe(stored)
  })
})

describe('toNativeSecurityMethod', () => {
  it.each(Object.values(SecurityMethod))('returns %s as the same method', (method) => {
    expect(toNativeSecurityMethod(method)).toBe(method)
  })
})
