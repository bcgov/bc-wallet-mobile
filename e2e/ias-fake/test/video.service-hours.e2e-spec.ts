import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { violations } from './drift/schemas.js'
import { createTestApp } from './support/app.js'

interface Period {
  start_day: string
  end_day: string
  start_time: string
  end_time: string
}

interface Closure {
  start_date: number
  end_date: number
  reason: string
  reason_description: string
}

interface Hours {
  time_zone: string
  regular_service_periods: Period[]
  service_unavailable_periods: Closure[]
}

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
const DEFAULT_PERIODS: Period[] = DAYS.map((day) => ({
  start_day: day,
  end_day: day,
  start_time: '00:00',
  end_time: '23:59',
}))
const DEFAULT_HOURS: Hours = {
  time_zone: 'America/Vancouver',
  regular_service_periods: DEFAULT_PERIODS,
  service_unavailable_periods: [],
}

const WEEKDAY: Period = { start_day: 'MONDAY', end_day: 'FRIDAY', start_time: '07:30', end_time: '17:00' }
const HOLIDAY: Closure = {
  start_date: 1_800_000_000,
  end_date: 1_800_086_400,
  reason: 'HOLIDAY',
  reason_description: 'Family Day',
}
const SET: Hours = {
  time_zone: 'America/Vancouver',
  regular_service_periods: [WEEKDAY],
  service_unavailable_periods: [HOLIDAY],
}

const nowSeconds = () => Math.floor(Date.now() / 1000)
const spanningNow = (reason: string): Closure => ({
  start_date: nowSeconds() - 60,
  end_date: nowSeconds() + 3600,
  reason,
  reason_description: 'Closed for a while',
})

describe('live call hours (e2e)', () => {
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

  const videoHours = async () => {
    const res = await request(server).get('/video/v2/service_hours').expect(200)
    expect(violations('ServiceHours', res.body)).toEqual([])
    return res.body as Hours
  }
  const view = async () => (await request(server).get('/__fake/service-hours').expect(200)).body as Hours
  const expectBoth = async (expected: Hours) => {
    expect(await view()).toEqual(expected)
    expect(await videoHours()).toEqual(expected)
  }
  const put = (body: object) => request(server).put('/__fake/service-hours').send(body)
  const set = async (body: object) => (await put(body).expect(200)).body as Hours
  const setBoth = () => set({ regular_service_periods: [WEEKDAY], service_unavailable_periods: [HOLIDAY] })
  const restore = (query = '') => request(server).delete(`/__fake/service-hours${query}`)

  it('reports the default hours when nothing is set', async () => {
    await expectBoth(DEFAULT_HOURS)
  })

  it('replaces both lists, and the video route reports them', async () => {
    expect(await setBoth()).toEqual(SET)
    await expectBoth(SET)
  })

  it('reports an empty list of regular periods unchanged on the video route', async () => {
    await set({ regular_service_periods: [] })
    expect((await videoHours()).regular_service_periods).toEqual([])
  })

  it.each(['HOLIDAY', 'MAINTENANCE'])(
    'reports a %s closure that spans now unchanged on the video route',
    async (reason) => {
      const closure = spanningNow(reason)
      await set({ service_unavailable_periods: [closure] })
      const hours = await videoHours()
      expect(hours.service_unavailable_periods).toEqual([closure])
      expect(hours.regular_service_periods).toEqual(DEFAULT_PERIODS)
    }
  )

  it('gives a list left out of a PUT its default', async () => {
    await setBoth()
    await set({ service_unavailable_periods: [HOLIDAY] })
    await expectBoth({ ...DEFAULT_HOURS, service_unavailable_periods: [HOLIDAY] })

    await setBoth()
    await set({ regular_service_periods: [WEEKDAY] })
    await expectBoth({ ...DEFAULT_HOURS, regular_service_periods: [WEEKDAY] })
  })

  it('restores the default hours on DELETE', async () => {
    await setBoth()
    const res = await restore().expect(204)
    expect(res.text).toBe('')
    await expectBoth(DEFAULT_HOURS)
  })

  it('keeps the hours through a reset of one client, and restores them on a full reset', async () => {
    app.get(ClientStore).save({
      clientId: 'a',
      registrationAccessToken: 'rat-a',
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    await setBoth()

    await request(server).post('/__fake/reset?client_id=a').expect(204)
    expect(app.get(ClientStore).get('a')).toBeUndefined()
    await expectBoth(SET)

    await request(server).post('/__fake/reset').expect(204)
    await expectBoth(DEFAULT_HOURS)
  })

  const raw = (body: string) => request(server).put('/__fake/service-hours').type('json').send(body)
  const period = (change: object) => put({ regular_service_periods: [{ ...WEEKDAY, ...change }] })
  const closure = (change: object) => put({ service_unavailable_periods: [{ ...HOLIDAY, ...change }] })
  // Valid apart from its media type: bracket keys parse into the same shape as the JSON body.
  const formPost = () =>
    request(server)
      .put('/__fake/service-hours')
      .type('form')
      .send(
        Object.entries(WEEKDAY)
          .map(([key, value]) => `regular_service_periods[0][${key}]=${value}`)
          .join('&')
      )

  it.each<[string, () => request.Test]>([
    ['an unknown start day', () => period({ start_day: 'FUNDAY' })],
    ['an unknown end day', () => period({ end_day: 'monday' })],
    ['an end time of 24:00', () => period({ end_time: '24:00' })],
    ['a one-digit hour', () => period({ start_time: '7:30' })],
    ['a time with no colon', () => period({ start_time: '0730' })],
    ['a numeric time', () => period({ start_time: 730 })],
    ['no end day', () => period({ end_day: undefined })],
    ['a closure ending before it starts', () => closure({ end_date: HOLIDAY.start_date - 1 })],
    ['an unknown reason', () => closure({ reason: 'STRIKE' })],
    ['no description', () => closure({ reason_description: undefined })],
    ['a string date', () => closure({ start_date: '1800000000' })],
    ['a fractional date', () => closure({ start_date: 1_800_000_000.5 })],
    ['a date past the maximum', () => closure({ end_date: 8_640_000_000_001 })],
    ['regular periods that are not a list', () => put({ regular_service_periods: WEEKDAY })],
    ['closures that are not a list', () => put({ service_unavailable_periods: null })],
    ['a null entry', () => put({ regular_service_periods: [null] })],
    ['an unknown key', () => put({ regular_service_periods: [], closures: [] })],
    ['a time zone', () => put({ regular_service_periods: [], time_zone: 'America/Vancouver' })],
    ['an array body', () => put([WEEKDAY])],
    ['no body', () => request(server).put('/__fake/service-hours')],
    ['an empty object', () => put({})],
    ['an empty JSON request', () => raw('')],
    ['a form post', formPost],
    ['a query string on PUT', () => put({ regular_service_periods: [] }).query({ client_id: 'a' })],
    [
      'valid regular periods beside a bad closure',
      () => put({ regular_service_periods: [], service_unavailable_periods: [{}] }),
    ],
    ['a valid entry beside a bad one', () => put({ regular_service_periods: [WEEKDAY, {}] })],
    ['a DELETE with a query string', () => restore('?client_id=a')],
    ['a DELETE with a body', () => restore().send({})],
  ])('answers 400 and changes nothing for %s', async (_name, call) => {
    await setBoth()
    const res = await call().expect(400)
    expect(res.body).toEqual({ error: 'invalid_request', error_description: expect.any(String) as string })
    await expectBoth(SET)
  })
})
