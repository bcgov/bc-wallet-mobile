import { AppConfig } from './app-config.js'

describe('AppConfig', () => {
  it('defaults PORT and GIT_SHA, and leaves the base URL to the request', () => {
    const config = AppConfig.fromEnv({})
    expect(config.port).toBe(3000)
    expect(config.publicBaseUrlOverride).toBeUndefined()
    expect(config.gitSha).toBe('dev')
    expect(config.version).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('reads PORT, PUBLIC_BASE_URL and GIT_SHA', () => {
    const config = AppConfig.fromEnv({
      PORT: '4000',
      PUBLIC_BASE_URL: 'http://192.168.1.20:4000/',
      GIT_SHA: 'abc123',
    })
    expect(config.port).toBe(4000)
    expect(config.publicBaseUrlOverride).toBe('http://192.168.1.20:4000')
    expect(config.gitSha).toBe('abc123')
  })

  it('rejects a non-numeric PORT', () => {
    expect(() => AppConfig.fromEnv({ PORT: 'abc' })).toThrow(/PORT/)
  })
})
