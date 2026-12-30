import type { NestExpressApplication } from '@nestjs/platform-express'
import request from 'supertest'

import { AppConfig } from '../src/config/app-config.js'
import { createTestApp } from './support/app.js'

const DISCOVERY = '/device/.well-known/openid-configuration'

// The whole key set, written out rather than read from the fake.
const URL_PATHS: Record<string, string> = {
  issuer: '/device/',
  authorization_endpoint: '/device/authorize',
  token_endpoint: '/device/token',
  userinfo_endpoint: '/device/userinfo',
  jwks_uri: '/device/jwk',
  registration_endpoint: '/device/register',
  device_authorization_endpoint: '/device/devicecode',
  client_metadata_endpoint: '/device/clients/metadata',
  saved_services_endpoint: '/device/services',
  attestation_endpoint: '/device/attestations',
  credential_endpoint: '/credentials/v1/person',
  cardtap_endpoint: '/cardtap',
  login_assertion_endpoint: '/cardtap/v3/mobile/assertion',
  terms_endpoint: '/cardtap/v3/terms',
  status_endpoint: '/cardtap/v3/status/{os}/mobile_card',
  account_endpoint: '/account',
  account_devices_endpoint: '/account/embedded/devices',
  video_call_endpoint: '/video',
  evidence_endpoint: '/evidence',
  barcodes_endpoint: '/device/barcodes',
  nonces_endpoint: '/device/nonces',
  events_endpoint: '/device/events',
}

const CONFIG_VALUES = {
  attestation_time_to_live: 60,
  allowed_identification_processes: [
    'IDIM L3 Remote BCSC Photo Identity Verification',
    'IDIM L3 Remote BCSC Non-Photo Identity Verification',
    'IDIM L3 Remote Non-BCSC Identity Verification',
  ],
  multiple_accounts_supported: false,
  maximum_accounts_per_device: 0,
  pair_device_with_qrcode_supported: true,
}

const expectedUrls = (base: string) =>
  Object.fromEntries(Object.entries(URL_PATHS).map(([key, path]) => [key, `${base}${path}`]))

const appWithEnv = (env: NodeJS.ProcessEnv) =>
  createTestApp({
    customize: (builder) => builder.overrideProvider(AppConfig).useValue(AppConfig.fromEnv(env)),
  })

describe('discovery (e2e)', () => {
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

  it('returns exactly the expected keys', async () => {
    const res = await request(app.getHttpServer()).get(DISCOVERY)
    expect(res.status).toBe(200)
    expect(Object.keys(res.body as object).sort()).toEqual(
      [...Object.keys(URL_PATHS), ...Object.keys(CONFIG_VALUES)].sort()
    )
  })
  it.each(['localhost:3000', '10.0.2.2:3000'])('advertises URLs on the caller host %s', async (host) => {
    const res = await request(app.getHttpServer()).get(DISCOVERY).set('Host', host)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ ...expectedUrls(`http://${host}`), ...CONFIG_VALUES })
  })
  it('advertises account_endpoint without a trailing slash', async () => {
    const res = await request(app.getHttpServer()).get(DISCOVERY).set('Host', '10.0.2.2:3000')
    const body = res.body as { account_endpoint: string }
    expect(body.account_endpoint).toBe('http://10.0.2.2:3000/account')
  })
  it('follows X-Forwarded-Proto and X-Forwarded-Host from a proxy', async () => {
    const res = await request(app.getHttpServer())
      .get(DISCOVERY)
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-Host', 'fake.example.test')
    expect(res.body).toMatchObject({
      issuer: 'https://fake.example.test/device/',
    })
  })
  it('uses PUBLIC_BASE_URL over the request host when set', async () => {
    const res = await request(overrideApp.getHttpServer()).get(DISCOVERY).set('Host', '10.0.2.2:3000')
    const body = res.body as Record<string, unknown>
    expect(body.issuer).toBe('https://ias.example.test/device/')
    for (const key of Object.keys(URL_PATHS)) {
      expect(body[key]).toBe(`https://ias.example.test${URL_PATHS[key]}`)
    }
  })
  it('answers the advertised credential endpoint with 404 not_implemented', async () => {
    const discovery = await request(app.getHttpServer()).get(DISCOVERY)
    const { credential_endpoint: credentialUrl } = discovery.body as { credential_endpoint: string }

    const credential = await request(app.getHttpServer()).post(new URL(credentialUrl).pathname)
    expect(credential.status).toBe(404)
    expect(credential.body).toEqual({ error: 'not_implemented' })
  })
})
