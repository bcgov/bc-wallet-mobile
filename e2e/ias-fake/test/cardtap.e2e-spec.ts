import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { AppConfig } from '../src/config/app-config.js'
import { createTestApp } from './support/app.js'

// Mirrors the app's status and terms types (app/src/bcsc-theme/api/hooks/useConfigApi.tsx).
interface StatusBody {
  status: string
  service: string
  minVersion: string
  minVersionNumber: string
  minVersionMessage: string
  supportedVersions: string[]
  contactLink: string
  controlNumber?: string
  statusMessage?: string
}
interface TermsBody {
  version: string
  date: string
  html: string
}

// Mirrors stripOuterDocumentTags in the app (app/src/bcsc-theme/utils/webview-utils.ts).
const stripOuterDocumentTags = (html: string): string =>
  html
    .replace(/<\/?html[^>]*>/gi, '')
    .replace(/<\/?head[^>]*>/gi, '')
    .replace(/<\/?body[^>]*>/gi, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .trim()

const CONTACT_PATH = '/static/help/contact-us.html'

const appWithEnv = (env: NodeJS.ProcessEnv) =>
  createTestApp({
    customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv(env)),
  })

describe('cardtap (e2e)', () => {
  let app: NestExpressApplication
  let overrideApp: NestExpressApplication

  beforeAll(async () => {
    app = await appWithEnv({})
    overrideApp = await appWithEnv({ PUBLIC_BASE_URL: 'https://ias.example.test/' })
  })

  afterAll(async () => {
    await app.close()
    await overrideApp.close()
  })

  describe.each(['ios', 'android'])('GET /cardtap/v3/status/%s/mobile_card', (os) => {
    const path = `/cardtap/v3/status/${os}/mobile_card`

    it('reports ok with the version fields the app reads', async () => {
      const res = await request(app.getHttpServer()).get(path)
      const body = res.body as StatusBody
      expect(res.status).toBe(200)
      expect(body.status).toBe('ok')
      expect(body.service).toBe('IAS')
      expect(body.minVersion).toBe('1')
      expect(body.minVersionNumber).toBe('1.0.0')
      expect(body.minVersionMessage).toBe('You must update this app to continue')
      expect(body.supportedVersions).toEqual(['1.0.0'])
    })
    it('omits controlNumber, and statusMessage while no notice is published', async () => {
      const res = await request(app.getHttpServer()).get(path)
      expect(res.status).toBe(200)
      expect((res.body as StatusBody).status).toBe('ok')
      expect(res.body).not.toHaveProperty('controlNumber')
      expect(res.body).not.toHaveProperty('statusMessage')
    })
    it('sends a current, valid Date header', async () => {
      const res = await request(app.getHttpServer()).get(path)
      expect(res.status).toBe(200)
      expect((res.body as StatusBody).status).toBe('ok')
      const date = res.headers.date
      expect(date).toBeDefined()
      expect(new Date(date).toUTCString()).toBe(date)
      expect(Math.abs(Date.parse(date) - Date.now())).toBeLessThan(5000)
    })
  })

  it('builds contactLink from the request host', async () => {
    const res = await request(app.getHttpServer())
      .get('/cardtap/v3/status/android/mobile_card')
      .set('Host', '10.0.2.2:3000')
    expect((res.body as StatusBody).contactLink).toBe(`http://10.0.2.2:3000${CONTACT_PATH}`)
  })
  it('builds contactLink from PUBLIC_BASE_URL when set', async () => {
    const res = await request(overrideApp.getHttpServer())
      .get('/cardtap/v3/status/android/mobile_card')
      .set('Host', '10.0.2.2:3000')
    expect((res.body as StatusBody).contactLink).toBe(`https://ias.example.test${CONTACT_PATH}`)
  })
  it('answers another client app name with 404 not_implemented', async () => {
    const res = await request(app.getHttpServer()).get('/cardtap/v3/status/ios/other_app')
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'not_implemented' })
  })

  describe('GET /cardtap/v3/terms', () => {
    it('returns version, date and html the app can use', async () => {
      const res = await request(app.getHttpServer()).get('/cardtap/v3/terms')
      const body = res.body as TermsBody
      expect(res.status).toBe(200)
      expect(typeof body.version).toBe('string')
      expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(stripOuterDocumentTags(body.html)).not.toBe('')
    })
  })
})
