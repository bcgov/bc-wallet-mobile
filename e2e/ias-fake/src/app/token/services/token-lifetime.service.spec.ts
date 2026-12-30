import { BadRequestException, NotFoundException } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { ClientRegistration, ClientStore, MobileAppStatus } from '../../../common/store/client.store.js'
import { DeviceCodeStatus, DeviceCodeStore } from '../../../common/store/device-code.store.js'
import { StoreModule } from '../../../common/store/store.module.js'
import { TokenLifetimeService } from './token-lifetime.service.js'
import { REFRESH_TOKEN_SECONDS } from './token.service.js'

const CLIENT: ClientRegistration = {
  clientId: 'client-a',
  registrationAccessToken: 'rat-a',
  metadata: { client_name: 'a' },
  jwks: { keys: [{ kid: 'k' }] },
  createdAt: new Date('2020-01-02T03:04:05Z'),
  mobileApp: { status: MobileAppStatus.Suspended },
}

describe('TokenLifetimeService', () => {
  let service: TokenLifetimeService
  let clients: ClientStore
  let save: ReturnType<typeof vi.spyOn>

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [StoreModule],
      providers: [TokenLifetimeService],
    }).compile()
    service = moduleRef.get(TokenLifetimeService)
    clients = moduleRef.get(ClientStore)
    clients.save(CLIENT)
    moduleRef.get(DeviceCodeStore).save({
      deviceCode: 'dc-a',
      userCode: 'ABCDEFGH',
      clientId: 'client-a',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
    })
    save = vi.spyOn(clients, 'save')
  })

  const body = (refresh_token_seconds: unknown) => ({ refresh_token_seconds })

  it('sets the lifetime by client_id, keeping the record’s other fields', () => {
    expect(service.set({ client_id: 'client-a' }, body(60))).toEqual({
      client_id: 'client-a',
      refresh_token_seconds: 60,
    })
    expect(clients.get('client-a')).toEqual({ ...CLIENT, refreshTokenSeconds: 60 })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('sets the lifetime by usercode, dashed and lower case', () => {
    expect(service.set({ usercode: 'abcd-efgh' }, body(90))).toEqual({
      client_id: 'client-a',
      refresh_token_seconds: 90,
    })
    expect(clients.get('client-a')?.refreshTokenSeconds).toBe(90)
  })

  it.each([1, REFRESH_TOKEN_SECONDS])('accepts the endpoint %i', (seconds) => {
    expect(service.set({ client_id: 'client-a' }, body(seconds)).refresh_token_seconds).toBe(seconds)
  })

  it.each([
    ['no selector', {}, body(60)],
    ['both selectors', { client_id: 'client-a', usercode: 'ABCDEFGH' }, body(60)],
    ['a null body', { client_id: 'client-a' }, null],
    ['a string body', { client_id: 'client-a' }, 'x'],
    ['an array body', { client_id: 'client-a' }, [60]],
    ['an empty object', { client_id: 'client-a' }, {}],
    ['an unknown key', { client_id: 'client-a' }, { refresh_token_seconds: 60, extra: 1 }],
    ['zero', { client_id: 'client-a' }, body(0)],
    ['a negative number', { client_id: 'client-a' }, body(-1)],
    ['a fraction', { client_id: 'client-a' }, body(1.5)],
    ['a string', { client_id: 'client-a' }, body('60')],
    ['one past five years', { client_id: 'client-a' }, body(REFRESH_TOKEN_SECONDS + 1)],
  ])('answers 400 and writes nothing for %s', (_name, query, payload) => {
    expect(() => service.set(query, payload)).toThrow(BadRequestException)
    expect(save).not.toHaveBeenCalled()
  })

  it.each([
    ['an unknown usercode', { usercode: 'ZZZZZZZZ' }, 'unknown_usercode'],
    ['an unknown client', { client_id: 'ghost' }, 'unknown_client'],
  ])('answers 404 and writes nothing for %s', (_name, query, error) => {
    let thrown: unknown
    try {
      service.set(query, body(60))
    } catch (caught) {
      thrown = caught
    }
    expect(thrown).toBeInstanceOf(NotFoundException)
    expect((thrown as NotFoundException).getResponse()).toEqual({ error })
    expect(save).not.toHaveBeenCalled()
  })
})
