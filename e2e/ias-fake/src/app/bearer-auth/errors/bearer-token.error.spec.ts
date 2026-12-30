import type { AccessTokenRecord } from '../../../common/store/token.store.js'
import { BearerTokenError, requireLive } from './bearer-token.error.js'

const stored: AccessTokenRecord = {
  accessToken: 'access-token-a',
  clientId: 'client-a',
  identityId: 'velma',
  expiresAt: new Date('2030-01-01T00:00:00Z'),
  grantExpiresAt: new Date('2030-01-02T00:00:00Z'),
}

const thrownBy = (run: () => unknown): BearerTokenError => {
  try {
    run()
  } catch (error) {
    if (error instanceof BearerTokenError) return error
  }
  throw new Error('expected a BearerTokenError')
}

describe('requireLive', () => {
  it('answers unauthorized for a missing bearer', () => {
    const error = thrownBy(() => requireLive({ status: 'missing' }))

    expect(error.getStatus()).toBe(401)
    expect(error.body).toEqual({
      error: 'unauthorized',
      error_description: 'Full authentication is required to access this resource',
    })
  })

  it('answers invalid_token for an unknown or expired bearer', () => {
    const error = thrownBy(() => requireLive({ status: 'invalid' }))

    expect(error.getStatus()).toBe(401)
    expect(error.body).toEqual({ error: 'invalid_token', error_description: 'Invalid access token' })
  })

  it('returns the record of a live bearer', () => {
    expect(requireLive({ status: 'live', record: stored })).toBe(stored)
  })
})
