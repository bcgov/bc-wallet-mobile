import { BadRequestException, NotFoundException } from '@nestjs/common'

import { DeviceCodeStatus, InMemoryDeviceCodeStore } from '../../common/store/device-code.store.js'
import { clientIdFor, clientIdFromQuery } from './client-selector.js'

describe('client selector', () => {
  let deviceCodes: InMemoryDeviceCodeStore

  beforeEach(() => {
    deviceCodes = new InMemoryDeviceCodeStore()
    deviceCodes.save({
      deviceCode: 'dc-a',
      userCode: 'ABCDEFGH',
      clientId: 'client-a',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
    })
  })

  describe('clientIdFor', () => {
    it('returns a client_id as given, known or not', () => {
      expect(clientIdFor({ name: 'client_id', value: 'nobody' }, deviceCodes)).toBe('nobody')
    })

    it('resolves a usercode the app shows dashed and lower-case', () => {
      expect(clientIdFor({ name: 'usercode', value: 'abcd-efgh' }, deviceCodes)).toBe('client-a')
    })

    it('answers 404 unknown_usercode for a usercode no device code holds', () => {
      const lookup = () => clientIdFor({ name: 'usercode', value: 'ZZZZZZZZ' }, deviceCodes)

      expect(lookup).toThrow(NotFoundException)
      try {
        lookup()
      } catch (error) {
        expect((error as NotFoundException).getResponse()).toEqual({ error: 'unknown_usercode' })
      }
    })
  })

  describe('clientIdFromQuery', () => {
    it('resolves either selector', () => {
      expect(clientIdFromQuery({ client_id: 'client-b' }, deviceCodes)).toBe('client-b')
      expect(clientIdFromQuery({ usercode: 'ABCD-EFGH' }, deviceCodes)).toBe('client-a')
    })

    it.each([
      ['both selectors', { client_id: 'client-a', usercode: 'ABCDEFGH' }],
      ['neither', {}],
    ])('answers 400 for %s', (_name, query) => {
      expect(() => clientIdFromQuery(query, deviceCodes)).toThrow(BadRequestException)
    })
  })
})
