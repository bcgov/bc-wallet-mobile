import { createHash } from 'node:crypto'

import { InMemoryClientStore } from '../../../common/store/client.store.js'
import {
  DeviceCodeRecord,
  DeviceCodeStatus,
  InMemoryDeviceCodeStore,
  VerificationStatus,
} from '../../../common/store/device-code.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import { EvidenceError } from '../errors/evidence.error.js'
import { VerificationService } from './verification.service.js'

const bearerFor = (claims: Record<string, string>) => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `Bearer ${part({ alg: 'none' })}.${part(claims)}.`
}

const status = (call: () => unknown): number | undefined => {
  try {
    call()
  } catch (error) {
    if (error instanceof EvidenceError) return error.status
    throw error
  }
  return undefined
}

const thrownError = (call: () => unknown): EvidenceError => {
  try {
    call()
  } catch (error) {
    return error as EvidenceError
  }
  throw new Error('expected a throw')
}

describe('VerificationService', () => {
  let service: VerificationService
  let deviceCodes: InMemoryDeviceCodeStore
  let first: string
  let second: string
  const unissued = '00000000-0000-4000-8000-000000000000'
  const bearer = bearerFor({ client_id: 'client-a', device_code: 'dc-a' })

  const record = () => deviceCodes.get('dc-a') as DeviceCodeRecord

  beforeEach(() => {
    deviceCodes = new InMemoryDeviceCodeStore()
    service = new VerificationService(
      deviceCodes,
      new DeviceRegistrationsService(new InMemoryClientStore(), deviceCodes)
    )
    deviceCodes.save({
      deviceCode: 'dc-a',
      userCode: 'ABCDEFGH',
      clientId: 'client-a',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
    })
    first = service.create(bearer).id
    second = service.create(bearer).id
  })

  it('derives the sha256 from the client, device code, id and prompt ids', () => {
    const expected = createHash('sha256').update(`client-a$dc-a$${first}$1$2$3`).digest('hex')
    expect(service.prompts(bearer, first).sha256).toBe(expected)
  })

  it('issues a UUID and never reissues an id', () => {
    const ids = [first, second, service.create(bearer).id]
    expect(new Set(ids).size).toBe(3)
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  })

  it.each([unissued, 'not-an-id', ''])('answers 400 id is invalid for %j, which it never issued', (id) => {
    const calls = [
      () => service.prompts(bearer, id),
      () => service.submit(bearer, id, { upload_uris: ['u1'] }),
      () => service.status(bearer, id),
      () => service.cancel(bearer, id),
    ]
    for (const call of calls) {
      const error = thrownError(call)
      expect(error.status).toBe(400)
      expect(error.body).toEqual({ message: 'id is invalid' })
    }
    expect(record().verifications).toBeUndefined()
  })

  it('stores nothing on create', () => {
    service.create(bearer)
    expect(record().verifications).toBeUndefined()
  })

  it('appends a submission and replaces, never mutates, the stored record and its list', () => {
    const before = record()
    service.submit(bearer, first, { upload_uris: ['u1'], sha256: 'abc' })
    const afterSubmit = record()
    expect(afterSubmit).not.toBe(before)
    expect(before.verifications).toBeUndefined()

    const listAfterSubmit = afterSubmit.verifications
    service.submit(bearer, second, { upload_uris: ['u2'] })
    expect(record().verifications).not.toBe(listAfterSubmit)
    expect(listAfterSubmit).toHaveLength(1)

    const beforeCancel = record()
    const entries = beforeCancel.verifications
    service.cancel(bearer, first)
    expect(record()).not.toBe(beforeCancel)
    expect(entries?.[0].status).toBe('pending')
    expect(record().verifications?.map(({ id, status: state }) => [id, state])).toEqual([
      [first, 'cancelled_by_user'],
      [second, 'pending'],
    ])
  })

  it('keeps the first submission when a pending id is submitted again', () => {
    service.submit(bearer, first, { upload_uris: ['first'] })
    service.submit(bearer, first, { upload_uris: ['second'] })
    expect(record().verifications).toEqual([{ id: first, status: 'pending', uploadUris: ['first'] }])
  })

  it('answers 404 once cancelled, on submit and status, and 404 on a second cancel', () => {
    service.submit(bearer, first, { upload_uris: ['first'] })
    service.cancel(bearer, first)
    expect(status(() => service.submit(bearer, first, {}))).toBe(404)
    expect(status(() => service.status(bearer, first))).toBe(404)
    expect(status(() => service.cancel(bearer, first))).toBe(404)
  })

  it('answers 401 on status and 404 on cancel for an id never submitted', () => {
    expect(status(() => service.status(bearer, first))).toBe(401)
    expect(status(() => service.cancel(bearer, first))).toBe(404)
  })

  describe('decideForUserCode', () => {
    const submit = (...ids: string[]) => {
      for (const id of ids) service.submit(bearer, id, { upload_uris: [`u-${id}`] })
    }
    const setDeviceCode = (changes: Partial<DeviceCodeRecord>) => deviceCodes.save({ ...record(), ...changes })
    it('approves a pending submission, replacing the record and its list', () => {
      submit(first)
      const before = record()
      const list = before.verifications

      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('decided')
      expect(record()).toEqual({
        deviceCode: 'dc-a',
        userCode: 'ABCDEFGH',
        clientId: 'client-a',
        status: DeviceCodeStatus.Approved,
        expiresAt: new Date('2030-01-01T00:00:00Z'),
        verifications: [{ id: first, status: 'verified', uploadUris: [`u-${first}`] }],
      })
      expect(record()).not.toBe(before)
      expect(record().verifications).not.toBe(list)
      expect(list).toEqual([{ id: first, status: 'pending', uploadUris: [`u-${first}`] }])
    })

    it('writes an approval in one save, with the verified submission and no decline message', () => {
      submit(first)
      setDeviceCode({ status: DeviceCodeStatus.Denied, userMessage: 'Counter said no' })
      const save = vi.spyOn(deviceCodes, 'save')

      service.decideForUserCode('ABCDEFGH', { approved: true })

      expect(save).toHaveBeenCalledTimes(1)
      const [[written]] = save.mock.calls
      expect(written.status).toBe(DeviceCodeStatus.Approved)
      expect(written.verifications).toEqual([{ id: first, status: 'verified', uploadUris: [`u-${first}`] }])
      expect(written).not.toHaveProperty('userMessage')
    })

    it('removes a decline message from the device code on approval', () => {
      submit(first)
      setDeviceCode({ status: DeviceCodeStatus.Denied, userMessage: 'Counter said no' })
      service.decideForUserCode('ABCDEFGH', { approved: true })
      expect(record().status).toBe(DeviceCodeStatus.Approved)
      expect(record()).not.toHaveProperty('userMessage')
    })

    it.each([
      [{ status: DeviceCodeStatus.Pending }],
      [{ status: DeviceCodeStatus.Approved }],
      [{ status: DeviceCodeStatus.Denied, userMessage: 'Counter said no' }],
    ])('declines a pending submission and leaves the device code as %j', (starting) => {
      submit(first)
      setDeviceCode(starting)
      const stored = record()
      const before = structuredClone(stored)

      expect(service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'Photo unclear' })).toBe('decided')
      expect(stored).toEqual(before)
      expect(record()).toEqual({
        ...before,
        verifications: [{ id: first, status: 'cancelled', uploadUris: [`u-${first}`], statusMessage: 'Photo unclear' }],
      })
    })

    it('decides only the latest submission and never falls through to an older one', () => {
      submit(first, second)
      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('decided')
      expect(record().verifications?.map(({ id, status: state }) => [id, state])).toEqual([
        [first, 'pending'],
        [second, 'verified'],
      ])

      const decided = structuredClone(record())
      const save = vi.spyOn(deviceCodes, 'save')
      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('decided')
      expect(save).not.toHaveBeenCalled()

      expect(service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'Late' })).toBe('not-found')
      expect(record()).toEqual(decided)
    })

    it('keeps the first message when a decline is repeated', () => {
      submit(first)
      service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'First' })
      const save = vi.spyOn(deviceCodes, 'save')
      expect(service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'Second' })).toBe('decided')
      expect(save).not.toHaveBeenCalled()
      expect(record().verifications?.[0].statusMessage).toBe('First')
    })

    it('does not decide when the latest submission was cancelled by the user, even with an older one pending', () => {
      submit(first, second)
      service.cancel(bearer, second)
      const before = structuredClone(record())

      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('not-found')
      expect(service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'No' })).toBe('not-found')
      expect(record()).toEqual(before)
      expect(record().verifications?.[0].status).toBe(VerificationStatus.Pending)
    })

    it('answers not-found and writes nothing for an unknown usercode, no submission and a Completed code', () => {
      const save = vi.spyOn(deviceCodes, 'save')
      expect(service.decideForUserCode('NOSUCHCODE', { approved: true })).toBe('not-found')
      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('not-found')
      expect(save).not.toHaveBeenCalled()

      submit(first)
      setDeviceCode({ status: DeviceCodeStatus.Completed })
      const completed = structuredClone(record())
      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('not-found')
      expect(record()).toEqual(completed)
    })

    it('answers not-found for a repeated approval once the device code is Completed', () => {
      submit(first)
      service.decideForUserCode('ABCDEFGH', { approved: true })
      setDeviceCode({ status: DeviceCodeStatus.Completed })
      const completed = structuredClone(record())

      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('not-found')
      expect(record()).toEqual(completed)
    })

    it('does not re-approve the device code when an approval is retried after a counter decline', () => {
      submit(first)
      service.decideForUserCode('ABCDEFGH', { approved: true })
      setDeviceCode({ status: DeviceCodeStatus.Denied, userMessage: 'Counter said no' })
      const save = vi.spyOn(deviceCodes, 'save')

      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('decided')
      expect(save).not.toHaveBeenCalled()
      expect(record()).toMatchObject({ status: DeviceCodeStatus.Denied, userMessage: 'Counter said no' })
    })

    it('makes a new id submitted after a decision pending and decidable', () => {
      submit(first)
      service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'No' })
      submit(second)
      expect(record().verifications?.[1].status).toBe(VerificationStatus.Pending)

      expect(service.decideForUserCode('ABCDEFGH', { approved: true })).toBe('decided')
      expect(record().status).toBe(DeviceCodeStatus.Approved)
      expect(record().verifications?.map(({ status: state }) => state)).toEqual(['cancelled', 'verified'])
    })
  })

  describe('a decided submission', () => {
    beforeEach(() => {
      service.submit(bearer, first, { upload_uris: ['u1'] })
      service.decideForUserCode('ABCDEFGH', { approved: false, statusMessage: 'Photo unclear' })
      service.submit(bearer, second, { upload_uris: ['u2'] })
      service.decideForUserCode('ABCDEFGH', { approved: true })
    })

    it('answers the status as verified, and as cancelled with the agent message', () => {
      expect(service.status(bearer, second)).toEqual({ id: second, status: 'verified' })
      expect(service.status(bearer, first)).toEqual({ id: first, status: 'cancelled', status_message: 'Photo unclear' })
    })

    it.each([
      ['declined', 0, ['u1']],
      ['verified', 1, ['u2']],
    ])(
      'answers submit of the %s id with 400 for an empty list and 500 for its original list',
      (_, position, original) => {
        const id = [first, second][position]
        const before = structuredClone(record())

        expect(status(() => service.submit(bearer, id, { upload_uris: [] }))).toBe(400)
        const error = thrownError(() => service.submit(bearer, id, { upload_uris: original }))
        expect(error.status).toBe(500)
        expect(error.body).toEqual({ message: 'Internal Server Error' })
        expect(record()).toEqual(before)
      }
    )

    it('answers a missing list with 400', () => {
      expect(status(() => service.submit(bearer, second, {}))).toBe(400)
    })

    it.each([
      ['declined', 0],
      ['verified', 1],
    ])('answers cancel of the %s id with 404 and leaves the entry', (_, position) => {
      const id = [first, second][position]
      const before = structuredClone(record())
      expect(status(() => service.cancel(bearer, id))).toBe(404)
      expect(record()).toEqual(before)
    })
  })
})
