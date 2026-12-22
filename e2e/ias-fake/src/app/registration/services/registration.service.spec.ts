import { HttpException } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import type { Request } from 'express'
import { decodeJwt } from 'jose'
import type { Mock } from 'vitest'

import { ClientStore } from '../../../common/store/client.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { AppConfigModule } from '../../../config/app-config.module.js'
import { CryptoModule } from '../../crypto/crypto.module.js'
import { CryptoService } from '../../crypto/services/crypto.service.js'
import { ScenariosService } from '../../scenarios/services/scenarios.service.js'
import { MAX_REGISTERED_KEYS, mergeKeys, RegistrationService, submittedKeys } from './registration.service.js'

const key = (kid: string | undefined, n = `n-${kid}`) =>
  kid === undefined ? { kty: 'RSA', n } : { kty: 'RSA', n, kid }
const reqWith = (token?: string): Request =>
  ({
    protocol: 'http',
    host: 'localhost:3000',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  }) as unknown as Request

const statusOf = async (call: () => unknown): Promise<{ status: number; body: unknown }> => {
  try {
    await call()
  } catch (error) {
    if (error instanceof HttpException) return { status: error.getStatus(), body: error.getResponse() }
    throw error
  }
  throw new Error('expected the call to throw')
}

const deferred = () => {
  let release: () => void = () => {}
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

describe('mergeKeys', () => {
  it('keeps the submitted keys first and untouched, then stored keys with another kid', () => {
    const submitted = [key('b')]
    expect(mergeKeys(submitted, [key('a')])).toEqual([key('b'), key('a')])
    expect(mergeKeys(submitted, [key('a')])[0]).toBe(submitted[0])
  })
  it('replaces a stored key that has the same kid', () => {
    expect(mergeKeys([key('a', 'new')], [key('a', 'old'), key('c')])).toEqual([key('a', 'new'), key('c')])
  })
  it('drops a stored key with no kid or a blank one', () => {
    expect(mergeKeys([key('b')], [key(undefined), { kty: 'RSA', kid: '  ' }, key('a')])).toEqual([key('b'), key('a')])
  })
  it('keeps the newest keys up to the cap', () => {
    const stored = [key('c'), key('b'), key('a')]
    expect(mergeKeys([key('d')], stored).map((k) => k.kid)).toEqual(['d', 'c', 'b'])
    expect(MAX_REGISTERED_KEYS).toBe(3)
  })
  it('carries a stored kid once, so a duplicate does not evict an older key', () => {
    expect(mergeKeys([key('c')], [key('a'), key('a'), key('b')]).map((k) => k.kid)).toEqual(['c', 'a', 'b'])
  })
  it('keeps every submitted key even past the cap', () => {
    const submitted = [key('e'), key('d'), key('c'), key('b')]
    expect(mergeKeys(submitted, [key('a')])).toEqual(submitted)
  })
})

describe('submittedKeys', () => {
  it.each([
    ['undefined', undefined],
    ['null', null],
    ['an array', []],
    ['a string', 'jwks'],
    ['no jwks', {}],
    ['jwks null', { jwks: null }],
    ['jwks an array', { jwks: [] }],
    ['keys missing', { jwks: {} }],
    ['keys an object', { jwks: { keys: {} } }],
    ['keys holding null', { jwks: { keys: [null] } }],
    ['keys holding an array', { jwks: { keys: [[]] } }],
    ['keys holding a number', { jwks: { keys: [1] } }],
  ])('refuses %s with 400 invalid_client_metadata', async (_name, body) => {
    const { status, body: error } = await statusOf(() => submittedKeys(body))
    expect(status).toBe(400)
    expect(error).toMatchObject({ error: 'invalid_client_metadata' })
  })
  it('accepts an empty key list and keys without any member checked', () => {
    expect(submittedKeys({ jwks: { keys: [] } })).toEqual([])
    expect(submittedKeys({ jwks: { keys: [{}] } })).toEqual([{}])
  })
})

describe('RegistrationService', () => {
  let service: RegistrationService
  let clients: ClientStore
  let signer: CryptoService
  let sign: CryptoService['sign']
  let endHeldCalls: Mock<ScenariosService['endHeldCalls']>

  const body = (kid: string, extra: Record<string, unknown> = {}) => ({ jwks: { keys: [key(kid)] }, ...extra })

  beforeEach(async () => {
    endHeldCalls = vi.fn()
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule, AppConfigModule, CryptoModule],
      providers: [
        RegistrationService,
        { provide: ScenariosService, useValue: { endHeldCalls } satisfies Pick<ScenariosService, 'endHeldCalls'> },
      ],
    }).compile()
    service = moduleRef.get(RegistrationService)
    clients = moduleRef.get(ClientStore)
    signer = moduleRef.get(CryptoService)
    sign = signer.sign.bind(signer)
  })

  const holdSigning = () => {
    const gate = deferred()
    const entered = deferred()
    vi.spyOn(signer, 'sign').mockImplementation(async (claims) => {
      entered.release()
      await gate.promise
      return sign(claims)
    })
    return { ...gate, entered: entered.promise }
  }

  it('counts time in seconds for client_id_issued_at and the token iat', async () => {
    const now = new Date('2026-03-04T05:06:07.890Z')
    const registered = await service.register(reqWith(), body('a'), now)
    const seconds = Math.floor(now.getTime() / 1000)
    expect(registered.client_id_issued_at).toBe(seconds)
    expect(decodeJwt(registered.registration_access_token).iat).toBe(seconds)
  })

  it('keeps client_id_issued_at at the registration time across an update', async () => {
    const registered = await service.register(reqWith(), body('a'), new Date('2026-03-04T05:06:07Z'))
    const updated = await service.update(
      reqWith(registered.registration_access_token),
      registered.client_id,
      body('b'),
      new Date('2026-03-05T00:00:00Z')
    )
    expect(updated.client_id_issued_at).toBe(registered.client_id_issued_at)
    expect(decodeJwt(updated.registration_access_token).iat).toBe(Date.parse('2026-03-05T00:00:00Z') / 1000)
  })

  describe('a registration racing a reset', () => {
    it('leaves the store empty when a reset lands while the token is being signed', async () => {
      const held = holdSigning()
      const racing = service.register(reqWith(), body('a'))
      await held.entered
      expect(clients.list()).toHaveLength(1)
      expect(clients.list()[0]?.registrationAccessToken).toBe('')
      clients.resetAll()
      held.release()

      const registered = await racing
      expect(registered.client_id).toBeTruthy()
      expect(clients.list()).toEqual([])
      expect(
        (await statusOf(() => service.read(reqWith(registered.registration_access_token), registered.client_id))).status
      ).toBe(401)
    })

    it('does not let a pending registration authorise any presented token', async () => {
      const held = holdSigning()
      const racing = service.register(reqWith(), body('a'))
      await held.entered
      const pendingId = clients.list()[0]?.clientId ?? ''
      for (const header of [undefined, 'Bearer ', 'Bearer', 'Bearer  ']) {
        const req = { protocol: 'http', host: 'x', headers: header === undefined ? {} : { authorization: header } }
        expect((await statusOf(() => service.read(req as unknown as Request, pendingId))).status).toBe(401)
      }
      held.release()
      await racing
    })

    it('removes the pending record when signing fails', async () => {
      vi.spyOn(signer, 'sign').mockRejectedValueOnce(new Error('signing failed'))
      await expect(service.register(reqWith(), body('a'))).rejects.toThrow('signing failed')
      expect(clients.list()).toEqual([])
    })

    it('commits the real token when nothing intervenes', async () => {
      const registered = await service.register(reqWith(), body('a'))
      expect(clients.get(registered.client_id)?.registrationAccessToken).toBe(registered.registration_access_token)
    })
  })

  it('gives each client its own policy arrays', async () => {
    const first = await service.register(reqWith(), body('a'))
    const second = await service.register(reqWith(), body('b'))
    first.grant_types.push('mutated')
    ;(clients.get(first.client_id)?.metadata.grant_types as string[]).push('mutated')
    expect(second.grant_types).not.toContain('mutated')
    expect(clients.get(second.client_id)?.metadata.grant_types).not.toContain('mutated')
    expect(service.read(reqWith(second.registration_access_token), second.client_id).grant_types).not.toContain(
      'mutated'
    )
  })

  describe('remove', () => {
    it("ends the client's held calls while it is still registered", async () => {
      const registered = await service.register(reqWith(), body('a'))
      let registeredAtCall: boolean | undefined
      endHeldCalls.mockImplementation(() => {
        registeredAtCall = clients.get(registered.client_id) !== undefined
      })

      service.remove(reqWith(registered.registration_access_token), registered.client_id)

      expect(endHeldCalls).toHaveBeenCalledExactlyOnceWith(registered.client_id)
      expect(registeredAtCall).toBe(true)
      expect(clients.get(registered.client_id)).toBeUndefined()
    })

    it('answers 401 and ends nothing for a wrong token', async () => {
      const registered = await service.register(reqWith(), body('a'))

      expect((await statusOf(() => service.remove(reqWith('wrong'), registered.client_id))).status).toBe(401)
      expect(endHeldCalls).not.toHaveBeenCalled()
      expect(clients.get(registered.client_id)).toBeDefined()
    })
  })

  describe('an update racing another change', () => {
    const registerA = async () => {
      const registered = await service.register(reqWith(), body('a'))
      return { clientId: registered.client_id, token: registered.registration_access_token }
    }

    it('answers 401 when a DELETE lands while the new token is being signed', async () => {
      const { clientId, token } = await registerA()
      const held = holdSigning()
      const racing = statusOf(() => service.update(reqWith(token), clientId, body('b')))
      await held.entered
      service.remove(reqWith(token), clientId)
      held.release()

      expect((await racing).status).toBe(401)
      expect(clients.get(clientId)).toBeUndefined()
    })

    it('answers 401 when a reset lands while the new token is being signed', async () => {
      const { clientId, token } = await registerA()
      const held = holdSigning()
      const racing = statusOf(() => service.update(reqWith(token), clientId, body('b')))
      await held.entered
      clients.resetAll()
      held.release()

      expect((await racing).status).toBe(401)
      expect(clients.get(clientId)).toBeUndefined()
    })

    it('lets one of two updates with the same token win, and only its token works', async () => {
      const { clientId, token } = await registerA()
      const held = holdSigning()
      const first = service.update(reqWith(token), clientId, body('b'))
      const second = service.update(reqWith(token), clientId, body('c'))
      await held.entered
      held.release()

      const outcomes = await Promise.allSettled([first, second])
      const [won] = outcomes.filter((o): o is PromiseFulfilledResult<Awaited<typeof first>> => o.status === 'fulfilled')
      expect(outcomes.filter((o) => o.status === 'rejected')).toHaveLength(1)
      expect(won).toBeDefined()
      expect(service.read(reqWith(won?.value.registration_access_token), clientId).jwks.keys[0]?.kid).toBe(
        won?.value.jwks.keys[0]?.kid
      )
      expect((await statusOf(() => service.read(reqWith(token), clientId))).status).toBe(401)
    })

    it('leaves the prior record and token usable when signing fails', async () => {
      const { clientId, token } = await registerA()
      vi.spyOn(signer, 'sign').mockRejectedValueOnce(new Error('signing failed'))

      await expect(service.update(reqWith(token), clientId, body('b'))).rejects.toThrow('signing failed')
      const read = service.read(reqWith(token), clientId)
      expect(read.registration_access_token).toBe(token)
      expect(read.jwks.keys.map((k) => k.kid)).toEqual(['a'])
    })
  })
})
