import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { AppConfig } from '../src/config/app-config.js'
import { violations } from './drift/schemas.js'
import { createTestApp } from './support/app.js'

interface StatusBody {
  status: string
  statusMessage?: string
  contactLink: string
  minVersion: string
  supportedVersions: string[]
}

// Mirrors the app: `toResult` (app/src/bcsc-theme/contexts/ServerStatusContext.tsx) and the notice banner
// condition (app/src/bcsc-theme/hooks/useBanners.tsx).
const showsBanner = ({ status, statusMessage }: StatusBody): boolean => status === 'ok' && Boolean(statusMessage)

type Notice = { message: string; contact_link?: string }
type View = { ios: Notice | null; android: Notice | null }

const NONE: View = { ios: null, android: null }
const PUBLISHED: Notice = { message: 'Planned work on Sunday.', contact_link: 'https://example.test/notice' }
const CONTACT_US = 'http://10.0.2.2:3000/static/help/contact-us.html'

describe('service notices (e2e)', () => {
  let app: NestExpressApplication
  let server: ReturnType<NestExpressApplication['getHttpServer']>

  beforeAll(async () => {
    // Without the environment's PUBLIC_BASE_URL, so the default link follows the request host.
    app = await createTestApp({
      customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv({})),
    })
    server = app.getHttpServer()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(async () => {
    await request(server).post('/__fake/reset').expect(204)
  })

  const status = async (os: string): Promise<StatusBody> => {
    const res = await request(server)
      .get(`/cardtap/v3/status/${os}/mobile_card`)
      .set('Host', '10.0.2.2:3000')
      .expect(200)
    expect(violations('ServerStatusResponseData', res.body)).toEqual([])
    return res.body as StatusBody
  }
  const view = async () => (await request(server).get('/__fake/service-notice').expect(200)).body as View
  const put = (body: object) => request(server).put('/__fake/service-notice').send(body)
  const publish = async (body: object) => (await put(body).expect(200)).body as View
  const clear = (query = '') => request(server).delete(`/__fake/service-notice${query}`)
  const bothPublished: View = { ios: PUBLISHED, android: PUBLISHED }

  it('publishes no notice by default, so the status call omits statusMessage', async () => {
    expect(await view()).toEqual(NONE)
    for (const os of ['ios', 'android']) {
      const body = await status(os)
      expect(body).not.toHaveProperty('statusMessage')
      expect(body.contactLink).toBe(CONTACT_US)
      expect(showsBanner(body)).toBe(false)
    }
  })

  it.each([
    ['ios', 'android'],
    ['android', 'ios'],
  ])('publishes to %s and leaves %s alone', async (published, other) => {
    const answered = await publish({ os: published, message: 'Slow today.' })
    expect(answered).toEqual({ ...NONE, [published]: { message: 'Slow today.' } })

    const body = await status(published)
    expect(body).toMatchObject({ status: 'ok', statusMessage: 'Slow today.' })
    expect(showsBanner(body)).toBe(true)
    expect(await status(other)).not.toHaveProperty('statusMessage')
  })

  it('publishes to both platforms when the notice names none', async () => {
    await publish({ message: 'Slow today.' })
    expect(showsBanner(await status('ios'))).toBe(true)
    expect(showsBanner(await status('android'))).toBe(true)
  })

  it('sends the contact link as given, and the contact-us page once a later notice has none', async () => {
    // Parsing would lower-case the host and add a slash.
    await publish({ os: 'ios', message: 'Slow today.', contact_link: 'https://EXAMPLE.test' })
    expect((await status('ios')).contactLink).toBe('https://EXAMPLE.test')

    expect((await publish({ os: 'ios', message: 'Still slow.' })).ios).toEqual({ message: 'Still slow.' })
    expect(await status('ios')).toMatchObject({ statusMessage: 'Still slow.', contactLink: CONTACT_US })
  })

  it('clears one platform or both', async () => {
    await publish(PUBLISHED)
    await clear('?os=ios').expect(204)
    expect(await view()).toEqual({ ios: null, android: PUBLISHED })
    expect(await status('ios')).not.toHaveProperty('statusMessage')

    await publish(PUBLISHED)
    await clear().expect(204)
    expect(await view()).toEqual(NONE)
    expect((await status('android')).contactLink).toBe(CONTACT_US)
  })

  it('holds a notice and the app versions together, and neither changes the other', async () => {
    const versions = { min_build: 9, supported_versions: ['2.0.0'] }
    await request(server).put('/__fake/app-versions').send(versions).expect(200)
    await publish(PUBLISHED)
    expect(await status('ios')).toMatchObject({
      statusMessage: PUBLISHED.message,
      minVersion: '9',
      supportedVersions: ['2.0.0'],
    })

    await clear().expect(204)
    expect(await status('ios')).toMatchObject({ minVersion: '9', supportedVersions: ['2.0.0'] })

    await publish(PUBLISHED)
    await request(server).delete('/__fake/app-versions').expect(204)
    expect(await status('ios')).toMatchObject({ statusMessage: PUBLISHED.message, minVersion: '1' })
  })

  it('answers an outage over a published notice, and the notice returns once the outage is cleared', async () => {
    await publish(PUBLISHED)
    await request(server)
      .put('/__fake/scenarios')
      .send({ route: 'cardtap_status', global: true, fault: 'outage', lifetime: 'sticky' })
      .expect(200)

    const down = await status('ios')
    expect(down.status).toBe('unavailable')
    expect(down.statusMessage).toEqual(expect.any(String))
    expect(down.statusMessage).not.toBe(PUBLISHED.message)
    expect(down.contactLink).not.toBe(PUBLISHED.contact_link)
    expect(down.contactLink).not.toBe(CONTACT_US)
    expect(showsBanner(down)).toBe(false)

    await request(server).delete('/__fake/scenarios?global=true').expect(204)
    expect(await status('ios')).toMatchObject({ status: 'ok', statusMessage: PUBLISHED.message })
  })

  it('keeps the notice through a reset of one client, and clears it on a full reset', async () => {
    app.get(ClientStore).save({
      clientId: 'a',
      registrationAccessToken: 'rat-a',
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    await publish(PUBLISHED)

    await request(server).post('/__fake/reset?client_id=a').expect(204)
    expect(app.get(ClientStore).get('a')).toBeUndefined()
    expect(await view()).toEqual(bothPublished)

    await request(server).post('/__fake/reset').expect(204)
    expect(await view()).toEqual(NONE)
  })

  const raw = (body: string) => request(server).put('/__fake/service-notice').type('json').send(body)
  const link = (contactLink: unknown) => put({ message: 'New.', contact_link: contactLink })

  it.each<[string, () => request.Test]>([
    ['a blank message', () => put({ message: '' })],
    ['a whitespace message', () => put({ message: ' \n\t ' })],
    ['no message', () => put({ contact_link: 'https://example.test' })],
    ['a numeric message', () => put({ message: 1 })],
    ['a message of 513 characters', () => put({ message: 'x'.repeat(513) })],
    ['a relative link', () => link('/static/help/contact-us.html')],
    ['an ftp link', () => link('ftp://example.test/notice')],
    ['a null link', () => link(null)],
    ['an array link', () => link(['https://example.test'])],
    ['a link with a leading space', () => link(' https://example.test/n')],
    ['a link with no slashes', () => link('https:example.test')],
    ['a link with a line break', () => link('https://ex\nample.test/n')],
    ['a link with a space in its path', () => link('https://example.test/a b')],
    ['a link with three slashes', () => link('https:///notice')],
    ['a link with a backslash', () => link('https://example.test\\n')],
    ['a link with a trailing control character', () => link('https://example.test/\u0001')],
    ['a link with a port out of range', () => link('https://e.test:99999')],
    ['an unknown key', () => put({ message: 'New.', contactLink: 'https://example.test' })],
    ['an unknown os', () => put({ os: 'windows', message: 'New.' })],
    ['an array body', () => put([{ message: 'New.' }])],
    ['a primitive body', () => raw('null')],
    ['no body', () => request(server).put('/__fake/service-notice')],
    ['a form post', () => request(server).put('/__fake/service-notice').type('form').send('message=New.')],
    ['a query string on PUT', () => put({ message: 'New.' }).query({ os: 'ios' })],
    ['a DELETE with a JSON body', () => clear().send({ os: 'ios' })],
    ['a DELETE of an unknown os', () => clear('?os=windows')],
    ['a DELETE of two platforms', () => clear('?os=ios&os=android')],
    ['a DELETE with an unknown parameter', () => clear('?bogus=1')],
  ])('answers 400 and changes nothing for %s', async (_name, call) => {
    await publish(PUBLISHED)
    await call().expect(400)
    expect(await view()).toEqual(bothPublished)
  })

  it('answers a refusal with an IAS-style error body', async () => {
    const res = await put({ message: ' ' }).expect(400)
    expect(res.body).toEqual({
      error: 'invalid_request',
      error_description: 'message must be a non-blank string of at most 512 characters',
    })
  })

  it('accepts a message of 512 characters, sent as given', async () => {
    const message = ` ${'x'.repeat(510)} `
    await publish({ message })
    expect((await status('ios')).statusMessage).toBe(message)
  })

  it('gives an OS the app does not use no notice', async () => {
    await publish(PUBLISHED)
    const body = await status('windows')
    expect(body).not.toHaveProperty('statusMessage')
    expect(body.contactLink).toBe(CONTACT_US)
  })

  it('never logs the control calls', async () => {
    await view()
    await publish(PUBLISHED)
    await clear().expect(204)
    expect((await request(server).get('/__fake/requests?unattributed=true')).body).toEqual({ requests: [] })
  })
})
