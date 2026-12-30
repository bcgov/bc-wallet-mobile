import { type AccessTokenRecord, InMemoryTokenStore } from '../../../common/store/token.store.js'
import { BearerAuthService } from './bearer-auth.service.js'

const NOW = new Date('2030-01-01T00:00:00Z')
const TOKEN = 'access-token-a'

const record = (expiresAt: Date): AccessTokenRecord => ({
  accessToken: TOKEN,
  clientId: 'client-a',
  identityId: 'velma',
  expiresAt,
  grantExpiresAt: new Date(NOW.getTime() + 86_400_000),
})

describe('BearerAuthService', () => {
  let tokens: InMemoryTokenStore
  let service: BearerAuthService

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    tokens = new InMemoryTokenStore()
    service = new BearerAuthService(tokens)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('a header that carries no bearer', () => {
    it.each([
      ['an absent header', undefined],
      ['an empty header', ''],
      ['another scheme', 'Basic dXNlcjpwYXNz'],
      ['the scheme alone', 'Bearer'],
      ['two tokens', 'Bearer a b'],
    ])('is missing for %s', (_name, header) => {
      tokens.saveAccessToken(record(new Date(NOW.getTime() + 60_000)))

      expect(service.accessToken(header)).toEqual({ status: 'missing' })
    })
  })

  it('is invalid for a token this fake never issued', () => {
    expect(service.accessToken('Bearer unknown')).toEqual({ status: 'invalid' })
  })

  it('reads the scheme without regard to case', () => {
    const stored = record(new Date(NOW.getTime() + 60_000))
    tokens.saveAccessToken(stored)

    expect(service.accessToken(`bearer ${TOKEN}`)).toEqual({ status: 'live', record: stored })
  })

  it('is live one millisecond before expiresAt and invalid at expiresAt', () => {
    const expiresAt = new Date(NOW.getTime() + 60_000)
    tokens.saveAccessToken(record(expiresAt))

    vi.setSystemTime(new Date(expiresAt.getTime() - 1))
    expect(service.accessToken(`Bearer ${TOKEN}`).status).toBe('live')

    vi.setSystemTime(expiresAt)
    expect(service.accessToken(`Bearer ${TOKEN}`)).toEqual({ status: 'invalid' })
  })

  it('returns the stored record for a live token', () => {
    const stored = record(new Date(NOW.getTime() + 60_000))
    tokens.saveAccessToken(stored)

    const check = service.accessToken(`Bearer ${TOKEN}`)

    expect(check.status === 'live' && check.record).toBe(stored)
  })
})
