import { AppConfig } from './app-config.js'

describe('AppConfig PORT', () => {
  it.each([
    ['', 3000],
    ['0', 0],
    ['65535', 65535],
  ])('reads %j as %d', (PORT, expected) => {
    expect(AppConfig.fromEnv({ PORT }).port).toBe(expected)
  })

  it.each(['-1', '65536', '1.5'])('rejects %j', (PORT) => {
    expect(() => AppConfig.fromEnv({ PORT })).toThrow(`PORT must be an integer from 0 to 65535, got "${PORT}"`)
  })
})
