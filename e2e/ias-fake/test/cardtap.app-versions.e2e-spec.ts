import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { ClientStore } from '../src/common/store/client.store.js'
import { violations } from './drift/schemas.js'
import { createTestApp } from './support/app.js'

// Mirrors the app's selectAppUpdate, getAppUpdate and isNewerVersion (app/src/bcsc-theme/state/update,
// app/src/utils/version.ts) at its checked-in build and version.
const APP_BUILD = 2801
const APP_VERSION = '4.3.0'

const isNewerVersion = (candidate: string, current: string): boolean => {
  const candidateParts = candidate.split('.')
  const currentParts = current.split('.')
  if (![...candidateParts, ...currentParts].every((part) => /^\d+$/.test(part))) return false
  for (let i = 0; i < Math.max(candidateParts.length, currentParts.length); i++) {
    const [left, right] = [Number(candidateParts[i] ?? 0), Number(currentParts[i] ?? 0)]
    if (left !== right) return left > right
  }
  return false
}

interface StatusBody {
  minVersion: string
  minVersionNumber: string
  supportedVersions: string[]
}

const appUpdate = ({ minVersion, supportedVersions }: StatusBody): string => {
  const minBuild = minVersion ? Number(minVersion) : undefined
  if (minBuild === undefined || Number.isNaN(minBuild)) return 'Unknown'
  if (APP_BUILD < minBuild) return 'Mandatory'
  return supportedVersions.some((version) => isNewerVersion(version, APP_VERSION)) ? 'Optional' : 'None'
}

type Platform = { min_build: number; supported_versions: string[] }
type View = { ios: Platform; android: Platform }

const DEFAULT: Platform = { min_build: 1, supported_versions: ['1.0.0'] }
const NOT_DEFAULT: View = {
  ios: { min_build: 5, supported_versions: ['2.0.0'] },
  android: { min_build: 7, supported_versions: ['3.0.0'] },
}

describe('app versions (e2e)', () => {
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

  const status = async (os: string) =>
    (await request(server).get(`/cardtap/v3/status/${os}/mobile_card`).expect(200)).body as StatusBody
  const decisions = async () => [appUpdate(await status('ios')), appUpdate(await status('android'))]
  const view = async () => (await request(server).get('/__fake/app-versions').expect(200)).body as View
  const put = (body: object) => request(server).put('/__fake/app-versions').send(body)
  const set = async (body: object) => (await put(body).expect(200)).body as View
  const restore = (query = '') => request(server).delete(`/__fake/app-versions${query}`)
  const setNotDefault = async () => {
    await set({ os: 'ios', ...NOT_DEFAULT.ios })
    await set({ os: 'android', ...NOT_DEFAULT.android })
  }

  it('asks for no update by default', async () => {
    expect(await view()).toEqual({ ios: DEFAULT, android: DEFAULT })
    expect(await decisions()).toEqual(['None', 'None'])
  })

  it('forces an update on the one platform whose minimum build is above the app', async () => {
    await set({ os: 'ios', min_build: APP_BUILD + 1 })
    expect((await status('ios')).minVersion).toBe('2802')
    expect(await decisions()).toEqual(['Mandatory', 'None'])
  })

  it('offers an update on both platforms for a newer supported version', async () => {
    await set({ supported_versions: ['1.0.0', '4.4.0'] })
    expect(await decisions()).toEqual(['Optional', 'Optional'])
  })

  it('reports the values in the order given, the first as minVersionNumber, with duplicates dropped', async () => {
    const answered = await set({ os: 'android', min_build: 9, supported_versions: ['4.3.0', '4.2.0', '4.3.0'] })
    expect(answered).toEqual({ ios: DEFAULT, android: { min_build: 9, supported_versions: ['4.3.0', '4.2.0'] } })

    const body = await status('android')
    expect(body.minVersion).toBe('9')
    expect(body.minVersionNumber).toBe('4.3.0')
    expect(body.supportedVersions).toEqual(['4.3.0', '4.2.0'])
    expect(violations('ServerStatusResponseData', body)).toEqual([])
  })

  it('keeps the value a set leaves out', async () => {
    await set({ os: 'ios', supported_versions: ['2.0.0'] })
    await set({ os: 'ios', min_build: 5 })
    expect((await view()).ios).toEqual({ min_build: 5, supported_versions: ['2.0.0'] })
  })

  it("keeps each platform's own value when a set names no platform", async () => {
    await setNotDefault()
    expect(await set({ min_build: 11 })).toEqual({
      ios: { min_build: 11, supported_versions: ['2.0.0'] },
      android: { min_build: 11, supported_versions: ['3.0.0'] },
    })
  })

  it('restores one platform or both', async () => {
    await setNotDefault()
    await restore('?os=ios').expect(204)
    expect(await view()).toEqual({ ios: DEFAULT, android: NOT_DEFAULT.android })

    await setNotDefault()
    await restore().expect(204)
    expect(await view()).toEqual({ ios: DEFAULT, android: DEFAULT })
  })

  it('keeps the versions through a reset of one client, and restores them on a full reset', async () => {
    app.get(ClientStore).save({
      clientId: 'a',
      registrationAccessToken: 'rat-a',
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    await setNotDefault()

    await request(server).post('/__fake/reset?client_id=a').expect(204)
    expect(app.get(ClientStore).get('a')).toBeUndefined()
    expect(await view()).toEqual(NOT_DEFAULT)

    await request(server).post('/__fake/reset').expect(204)
    expect(await view()).toEqual({ ios: DEFAULT, android: DEFAULT })
  })

  const raw = (body: string) => request(server).put('/__fake/app-versions').type('json').send(body)

  it.each<[string, () => request.Test]>([
    ['an array body', () => put([{ min_build: 2 }])],
    ['a primitive body', () => raw('null')],
    ['no body', () => request(server).put('/__fake/app-versions')],
    ['an unknown key', () => put({ min_build: 2, minBuild: 2 })],
    ['an unknown os', () => put({ os: 'windows', min_build: 2 })],
    ['neither value', () => put({ os: 'ios' })],
    ['a min_build of 0', () => put({ min_build: 0 })],
    ['a fractional min_build', () => put({ min_build: 1.5 })],
    ['a string min_build', () => put({ min_build: '5' })],
    ['a min_build past a 32-bit integer', () => put({ min_build: 2_147_483_648 })],
    ['an empty list', () => put({ supported_versions: [] })],
    ['a list that is a string', () => put({ supported_versions: '1.0.0' })],
    ['a version with a letter', () => put({ supported_versions: ['v1'] })],
    ['an empty version', () => put({ supported_versions: ['1.0.0', ''] })],
    ['a version of 17 characters', () => put({ supported_versions: ['1.0.0.0.0.0.0.0.0'] })],
    ['a numeric version', () => put({ supported_versions: [1] })],
    ['a good min_build with a bad list', () => put({ min_build: 2, supported_versions: ['x'] })],
    ['a query string on PUT', () => put({ min_build: 2 }).query({ os: 'ios' })],
    ['a DELETE with a JSON body', () => restore().send({ os: 'ios' })],
    ['a DELETE with a text body', () => restore().type('text').send('os=ios')],
    ['a DELETE of an unknown os', () => restore('?os=windows')],
    ['a DELETE of two platforms', () => restore('?os=ios&os=android')],
    ['a DELETE with an unknown parameter', () => restore('?bogus=1')],
  ])('answers 400 and changes nothing for %s', async (_name, call) => {
    await setNotDefault()
    await call().expect(400)
    expect(await view()).toEqual(NOT_DEFAULT)
  })

  it('refuses a form post that is valid apart from its media type', async () => {
    await setNotDefault()
    const res = await request(server)
      .put('/__fake/app-versions')
      .type('form')
      .send('supported_versions[]=9.0.0')
      .expect(400)
    expect(res.body).toEqual({ error: 'invalid_request', error_description: 'The body must be a JSON object' })
    expect(await view()).toEqual(NOT_DEFAULT)
  })

  it('accepts a version of 16 characters and the largest build number', async () => {
    const answered = await set({ os: 'ios', min_build: 2_147_483_647, supported_versions: ['10.0.0.0.0.0.0.0'] })
    expect(answered.ios).toEqual({ min_build: 2_147_483_647, supported_versions: ['10.0.0.0.0.0.0.0'] })
  })

  it('answers a refusal with an IAS-style error body', async () => {
    const res = await put({ os: 'windows', min_build: 2 }).expect(400)
    expect(res.body).toEqual({ error: 'invalid_request', error_description: 'os must be one of ios, android' })
  })

  it('gives an OS the app does not use the default versions', async () => {
    await setNotDefault()
    expect(await status('windows')).toMatchObject({ minVersion: '1', supportedVersions: ['1.0.0'] })
  })

  it('never logs the control calls', async () => {
    await view()
    await set({ min_build: 2 })
    await restore().expect(204)
    expect((await request(server).get('/__fake/requests?unattributed=true')).body).toEqual({ requests: [] })
  })
})
