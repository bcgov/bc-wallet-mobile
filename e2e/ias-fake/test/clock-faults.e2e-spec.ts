import type { NestExpressApplication } from '@nestjs/platform-express'
import { UnsecuredJWT } from 'jose'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, DeviceCodeStore } from '../src/common/store/device-code.store.js'
import { androidShapedJwk, DEVICE_KEY_A } from './crypto/device-keys.js'
import { createTestApp } from './support/app.js'

const STATUS_PATH = '/cardtap/v3/status/ios/mobile_card'
const FIVE_MINUTES_MS = 5 * 60_000
const EXPIRED = 'Assertion Token is expired: fault-catalogue'
const FUTURE = 'Assertion Token was issued in the future: fault-catalogue'
const SIGNATURE = 'Signature did not validate for presented JWT authentication.'

type ErrorBody = { error: string; error_description: string }

// Whole seconds: Date has one-second resolution, so allow a little over for the request itself.
const offsetMs = (res: request.Response) => Date.parse(res.headers.date) - Date.now()
const expectOffsetMinutes = (res: request.Response, minutes: number) =>
  expect(Math.abs(offsetMs(res) - minutes * 60_000)).toBeLessThan(3000)

// Mirrors the app's isClockSkewed (api/client.ts): a status Date five minutes or more off.
const statusDateIsSkewed = (res: request.Response) => Math.abs(offsetMs(res)) >= FIVE_MINUTES_MS

// Mirrors the app's isAssertionClockSkew and isDeviceClockInSync (utils/axios-error-utils.ts): with no usable
// Date the clock is blamed.
const isAssertionClockSkew = (res: request.Response) => {
  const text = (res.body as ErrorBody).error_description
  const serverTime = Date.parse(res.headers.date)
  const inSync = !Number.isNaN(serverTime) && Math.abs(serverTime - Date.now()) < FIVE_MINUTES_MS
  return (
    res.status === 401 &&
    (text.startsWith('Assertion Token was issued in the future') ||
      (text.startsWith('Assertion Token is expired') && !inSync))
  )
}

describe('clock faults (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

  beforeAll(async () => {
    app = await createTestApp()
    server = app.getHttpServer()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  const setFault = (route: string, fault: unknown) =>
    request(server).put('/__fake/scenarios').send({ route, global: true, fault, lifetime: 'once' }).expect(200)
  const status = () => request(server).get(STATUS_PATH)
  const tokenCall = () => request(server).post('/device/token').type('form').send({ client_id: 'a' })

  describe('date_skew on the status response', () => {
    it.each([6, -6, 4, -4])(
      'sends a Date %i minutes off, which the app counts as skewed only at five minutes or more',
      async (minutes) => {
        await setFault('cardtap_status', { kind: 'date_skew', minutes })

        const res = await status()

        expect(res.status).toBe(200)
        expectOffsetMinutes(res, minutes)
        expect(statusDateIsSkewed(res)).toBe(Math.abs(minutes) >= 5)
      }
    )

    it('sends the real body, and a once skew is consumed by the first response', async () => {
      const plain = await status()
      await setFault('cardtap_status', { kind: 'date_skew', minutes: 6 })

      const skewed = await status()
      const next = await status()

      expect(skewed.body).toEqual(plain.body)
      expectOffsetMinutes(skewed, 6)
      expectOffsetMinutes(next, 0)
    })
  })

  describe('the client assertion 401s', () => {
    it.each([
      ['assertion_issued_in_future', FUTURE, 0, true],
      ['assertion_expired_clock_skew', EXPIRED, 10, true],
      ['bad_client_assertion', SIGNATURE, 0, false],
    ])(
      "%s answers 401 unauthorized with a Date %i minutes ahead; the app's rule reads it as clock skew: %s",
      async (name, text, minutes, skew) => {
        await setFault('token', name)

        const res = await tokenCall()

        expect(res.status).toBe(401)
        expect(res.body).toEqual({ error: 'unauthorized', error_description: text })
        expectOffsetMinutes(res, minutes)
        expect(isAssertionClockSkew(res)).toBe(skew)
      }
    )

    it("sends the expired text with a current Date from a response fault, which the app's rule does not read as skew", async () => {
      await setFault('token', { status: 401, body: { error: 'unauthorized', error_description: EXPIRED } })

      const res = await tokenCall()

      expect(res.status).toBe(401)
      expect(res.body).toEqual({ error: 'unauthorized', error_description: EXPIRED })
      expectOffsetMinutes(res, 0)
      expect(isAssertionClockSkew(res)).toBe(false)
    })

    it('answers bad_client_assertion whatever was sent, and verifies nothing otherwise', async () => {
      app.get(ClientStore).save({
        clientId: 'signed',
        registrationAccessToken: 'rat-signed',
        metadata: {},
        jwks: { keys: [androidShapedJwk(DEVICE_KEY_A, 'k')] },
        createdAt: new Date(),
      })
      const code = (
        await request(server)
          .post('/device/devicecode')
          .type('form')
          .send({ client_id: 'signed', card_serial_number: 'C42606379', birth_date: '1998-11-14' })
      ).body as { device_code: string }
      const store = app.get(DeviceCodeStore)
      store.save({ ...(store.get(code.device_code) as DeviceCodeRecord), status: DeviceCodeStatus.Approved })
      const exchange = () =>
        request(server)
          .post('/device/token')
          .type('form')
          .send({
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code: code.device_code,
            client_id: 'signed',
            client_assertion: new UnsecuredJWT({}).setIssuer('signed').setSubject('signed').encode(),
          })
      await setFault('token', 'bad_client_assertion')

      const rejected = await exchange()

      expect(rejected.status).toBe(401)
      expect(rejected.body).toEqual({ error: 'unauthorized', error_description: SIGNATURE })
      expect((await exchange()).status).toBe(200)
    })
  })
})
