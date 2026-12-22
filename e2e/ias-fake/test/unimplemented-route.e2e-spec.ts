import { Controller, Get, Module, NotFoundException } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { createTestApp } from './support/app.js'

@Controller('__test')
class ThrowsNotFoundController {
  @Get('missing')
  missing() {
    throw new NotFoundException('no such thing')
  }
}

@Module({ controllers: [ThrowsNotFoundController] })
class ThrowsNotFoundModule {}

describe('unknown routes (e2e)', () => {
  let app: NestExpressApplication

  beforeAll(async () => {
    app = await createTestApp({ imports: [ThrowsNotFoundModule] })
  })

  afterAll(async () => {
    await app.close()
  })

  it('answers an unbuilt IAS call with 404 not_implemented', async () => {
    const res = await request(app.getHttpServer()).post('/device/nonces').send({ client_id: 'abc' })
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'not_implemented' })
  })
  it('passes through a 404 thrown by a matched route', async () => {
    const res = await request(app.getHttpServer()).get('/__test/missing')
    expect(res.status).toBe(404)
    expect(res.body).toMatchObject({
      statusCode: 404,
      message: 'no such thing',
    })
  })
})
