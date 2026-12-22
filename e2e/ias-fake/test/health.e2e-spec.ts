import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { createTestApp } from './support/app.js'

describe('/__fake (e2e)', () => {
  let app: NestExpressApplication

  beforeAll(async () => {
    app = await createTestApp()
  })

  afterAll(async () => {
    await app.close()
  })

  it('GET /__fake/health returns 200 with a current Date header', async () => {
    const res = await request(app.getHttpServer()).get('/__fake/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
    const skewMs = Math.abs(Date.parse(res.headers.date) - Date.now())
    expect(skewMs).toBeLessThan(5_000)
  })

  it('GET /__fake/version returns the package version and the dev sha', async () => {
    const res = await request(app.getHttpServer()).get('/__fake/version')
    expect(res.status).toBe(200)
    const body = res.body as { version: string; sha: string }
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(body.sha).toBe(process.env.GIT_SHA || 'dev')
  })
})
