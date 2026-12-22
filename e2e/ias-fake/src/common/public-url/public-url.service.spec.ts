import type { Request } from 'express'

import { AppConfig } from '../../config/app-config.js'
import { PublicUrlService } from './public-url.service.js'

const requestFrom = (host: string, protocol = 'http'): Request => ({ protocol, host }) as unknown as Request

describe('PublicUrlService', () => {
  it('follows the request host when PUBLIC_BASE_URL is unset', () => {
    const urls = new PublicUrlService(AppConfig.fromEnv({}))
    expect(urls.urlFor(requestFrom('localhost:3000'), '/device/token')).toBe('http://localhost:3000/device/token')
    expect(urls.urlFor(requestFrom('10.0.2.2:3000'), 'device/')).toBe('http://10.0.2.2:3000/device/')
  })

  it('uses PUBLIC_BASE_URL, without its trailing slash, when set', () => {
    const urls = new PublicUrlService(AppConfig.fromEnv({ PUBLIC_BASE_URL: 'https://fake.example.test/' }))
    expect(urls.urlFor(requestFrom('10.0.2.2:3000'), '/device/jwk')).toBe('https://fake.example.test/device/jwk')
  })
})
