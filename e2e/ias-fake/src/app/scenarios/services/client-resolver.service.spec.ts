import type { Request } from 'express'
import { UnsecuredJWT } from 'jose'

import { InMemoryClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeStatus, InMemoryDeviceCodeStore } from '../../../common/store/device-code.store.js'
import { ClientResolverService } from './client-resolver.service.js'

const jwt = (claims: Record<string, unknown>) => new UnsecuredJWT(claims).encode()

const request = (parts: { params?: Record<string, string>; body?: unknown; bearer?: string }) =>
  ({
    params: parts.params ?? {},
    body: parts.body,
    headers: parts.bearer === undefined ? {} : { authorization: `Bearer ${parts.bearer}` },
  }) as unknown as Request

describe('ClientResolverService', () => {
  let clients: InMemoryClientStore
  let deviceCodes: InMemoryDeviceCodeStore
  let resolver: ClientResolverService

  beforeEach(() => {
    clients = new InMemoryClientStore()
    deviceCodes = new InMemoryDeviceCodeStore()
    resolver = new ClientResolverService(clients, deviceCodes)
    deviceCodes.save({
      deviceCode: 'dc-a',
      userCode: 'USERA',
      clientId: 'client-a',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date(Date.now() + 60_000),
    })
  })

  it('reads a form client_id', () => {
    expect(resolver.resolve(request({ body: { client_id: 'client-a', grant_type: 'refresh_token' } }))).toBe('client-a')
  })

  it('reads iss from a client assertion and ignores sub', () => {
    const audience = 'http://localhost:3000/device/'
    const both = jwt({ iss: 'client-a', sub: 'client-b', aud: audience })
    expect(resolver.resolve(request({ body: { client_assertion: both } }))).toBe('client-a')
    const subOnly = jwt({ sub: 'client-b', aud: audience })
    expect(resolver.resolve(request({ body: { client_assertion: subOnly } }))).toBeUndefined()
  })

  it('leaves a sub-only client assertion unattributed instead of falling through to the bearer', () => {
    const subOnly = jwt({ sub: 'client-a' })
    const bearer = jwt({ client_id: 'client-b' })
    expect(resolver.resolve(request({ body: { client_assertion: subOnly }, bearer }))).toBeUndefined()
    expect(resolver.resolve(request({ body: { client_assertion: 'not-a-jwt' }, bearer }))).toBeUndefined()
    expect(resolver.resolve(request({ body: { client_assertion: '' }, bearer }))).toBe('client-b')
  })

  it('reads client_id from a pre-verification bearer', () => {
    const bearer = jwt({ client_id: 'client-a', device_code: 'dc-a' })
    expect(resolver.resolve(request({ bearer }))).toBe('client-a')
  })

  it('reads azp from a bearer JWT and ignores sub and aud', () => {
    const bearer = jwt({ azp: 'client-a', sub: 'some-user' })
    expect(resolver.resolve(request({ bearer }))).toBe('client-a')
    expect(resolver.resolve(request({ bearer: jwt({ sub: 'some-user' }) }))).toBeUndefined()
    expect(resolver.resolve(request({ bearer: jwt({ aud: 'client-a' }) }))).toBeUndefined()
    expect(resolver.resolve(request({ bearer: jwt({ aud: ['client-a'] }) }))).toBeUndefined()
    expect(resolver.resolve(request({ bearer: jwt({ aud: ['client-b'], azp: 'client-a' }) }))).toBe('client-a')
  })

  it('prefers a matching registration access token over JWT claims', () => {
    clients.save({
      clientId: 'client-b',
      registrationAccessToken: 'rat-b',
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    expect(resolver.resolve(request({ bearer: 'rat-b' }))).toBe('client-b')
    clients.save({
      clientId: 'client-c',
      registrationAccessToken: jwt({ client_id: 'client-a' }),
      metadata: {},
      jwks: { keys: [] },
      createdAt: new Date(),
    })
    expect(resolver.resolve(request({ bearer: jwt({ client_id: 'client-a' }) }))).toBe('client-c')
  })

  describe('when sources conflict', () => {
    it('prefers a bearer client_id over its azp', () => {
      expect(resolver.resolve(request({ bearer: jwt({ client_id: 'client-a', azp: 'client-b' }) }))).toBe('client-a')
    })

    it('prefers a form client_id over a client assertion', () => {
      const body = { client_id: 'client-a', client_assertion: jwt({ iss: 'client-b', sub: 'client-b' }) }
      expect(resolver.resolve(request({ body }))).toBe('client-a')
    })

    it('prefers a client assertion over a bearer', () => {
      const body = { client_assertion: jwt({ iss: 'client-a', sub: 'client-a' }) }
      expect(resolver.resolve(request({ body, bearer: jwt({ client_id: 'client-b' }) }))).toBe('client-a')
    })

    it('prefers a form client_id over a bearer', () => {
      const req = request({ body: { client_id: 'client-a' }, bearer: jwt({ client_id: 'client-b' }) })
      expect(resolver.resolve(req)).toBe('client-a')
    })
  })

  it('lets a path usercode win over a conflicting form client_id and bearer', () => {
    const req = request({
      params: { usercode: 'USER-A' },
      body: { client_id: 'client-b' },
      bearer: jwt({ client_id: 'client-b' }),
    })
    expect(resolver.resolve(req)).toBe('client-a')
  })

  it('resolves a lower-case dashed or spaced path usercode', () => {
    expect(resolver.resolve(request({ params: { usercode: 'user-a' } }))).toBe('client-a')
    expect(resolver.resolve(request({ params: { usercode: ' u s e r a ' } }))).toBe('client-a')
  })

  it('leaves an unknown path usercode unattributed even with a valid bearer', () => {
    const req = request({ params: { usercode: 'NOPE' }, bearer: jwt({ client_id: 'client-b' }) })
    expect(resolver.resolve(req)).toBeUndefined()
  })

  describe('a path client_id', () => {
    it('is read verbatim, as the barcode lookup carries its client only there', () => {
      expect(resolver.resolve(request({ params: { client_id: 'client-a' } }))).toBe('client-a')
      expect(resolver.resolve(request({ params: { client_id: 'Client A/1' } }))).toBe('Client A/1')
    })

    it('wins over a conflicting body client_id, assertion and bearer', () => {
      const req = request({
        params: { client_id: 'client-a' },
        body: { client_id: 'client-b', client_assertion: jwt({ iss: 'client-b' }) },
        bearer: jwt({ client_id: 'client-b' }),
      })
      expect(resolver.resolve(req)).toBe('client-a')
    })

    it('yields to a path usercode, even an unknown one', () => {
      expect(resolver.resolve(request({ params: { usercode: 'USER-A', client_id: 'client-b' } }))).toBe('client-a')
      expect(resolver.resolve(request({ params: { usercode: 'NOPE', client_id: 'client-b' } }))).toBeUndefined()
    })

    it('is skipped when empty, falling back to the body and bearer sources', () => {
      expect(resolver.resolve(request({ params: { client_id: '' }, body: { client_id: 'client-b' } }))).toBe('client-b')
      expect(resolver.resolve(request({ params: { client_id: '' } }))).toBeUndefined()
    })

    it('does not read the registration routes clientId parameter', () => {
      expect(resolver.resolve(request({ params: { clientId: 'client-a' } }))).toBeUndefined()
    })
  })

  it('tolerates an undefined body, a Buffer body, an opaque bearer and a JWE bearer', () => {
    expect(resolver.resolve(request({}))).toBeUndefined()
    expect(resolver.resolve(request({ body: Buffer.from('client_id=client-a') }))).toBeUndefined()
    expect(resolver.resolve(request({ bearer: 'opaque-token' }))).toBeUndefined()
    expect(resolver.resolve(request({ bearer: 'a.b.c.d.e' }))).toBeUndefined()
    expect(
      resolver.resolve(request({ body: { client_assertion: 'not-a-jwt', client_id: ['x', 'y'] } }))
    ).toBeUndefined()
  })
})
