import { createHash } from 'node:crypto'

import type { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { InMemoryClientStore } from '../../../common/store/client.store.js'
import { DeviceCodeRecord, DeviceCodeStatus, InMemoryDeviceCodeStore } from '../../../common/store/device-code.store.js'
import { DeviceRegistrationsService } from '../../device-registrations/services/device-registrations.service.js'
import { EvidenceError } from '../errors/evidence.error.js'
import { EvidenceUploadService } from './evidence-upload.service.js'

const bearerFor = (claims: Record<string, string>) => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `Bearer ${part({ alg: 'none' })}.${part(claims)}.`
}

const rejection = async (call: Promise<unknown>): Promise<number | undefined> => {
  try {
    await call
  } catch (error) {
    if (error instanceof EvidenceError) return error.status
    throw error
  }
  return undefined
}

// A stream the test advances one chunk at a time.
const openStream = () => {
  const queue: (Buffer | Error | null)[] = []
  let wake: (() => void) | undefined
  const push = (item: Buffer | Error | null) => {
    queue.push(item)
    wake?.()
  }
  const iterable: AsyncIterable<Buffer> = {
    async *[Symbol.asyncIterator]() {
      for (;;) {
        while (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve))
        const next = queue.shift()
        if (next === null) return
        if (next instanceof Error) throw next
        yield next as Buffer
      }
    },
  }
  return { iterable, push }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('EvidenceUploadService.receive', () => {
  let service: EvidenceUploadService
  let deviceCodes: InMemoryDeviceCodeStore
  const bearer = bearerFor({ client_id: 'client-a', device_code: 'dc-a' })
  const declared = { contentType: 'image/jpeg', contentLength: 3 }

  const record = () => deviceCodes.get('dc-a') as DeviceCodeRecord
  const receipt = (ref: string) => record().evidenceUploads?.find((upload) => upload.ref === ref)?.received
  const digest = (...chunks: string[]) => createHash('sha256').update(chunks.join('')).digest('hex')

  beforeEach(() => {
    deviceCodes = new InMemoryDeviceCodeStore()
    const registrations = new DeviceRegistrationsService(new InMemoryClientStore(), deviceCodes)
    service = new EvidenceUploadService(deviceCodes, {} as PublicUrlService, registrations)
    deviceCodes.save({
      deviceCode: 'dc-a',
      userCode: 'ABCDEFGH',
      clientId: 'client-a',
      status: DeviceCodeStatus.Pending,
      expiresAt: new Date('2030-01-01T00:00:00Z'),
      evidenceUploads: [
        { ref: 'r1', kind: 'photo', declared },
        { ref: 'r2', kind: 'photo', declared },
      ],
    })
  })

  it('hashes a multi-chunk stream to the digest of the whole body, and keeps no bytes', async () => {
    const { iterable, push } = openStream()
    const done = service.receive(bearer, 'r1', 'image/jpeg', iterable)
    for (const chunk of ['abc', 'defg', 'h']) push(Buffer.from(chunk))
    push(null)
    await done

    expect(record().evidenceUploads?.[0]).toEqual({
      ref: 'r1',
      kind: 'photo',
      declared,
      received: {
        sha256: '9c56cc51b374c3ba189210d5b6d4bf57790d351c96c47c02190ecf1e430635ab',
        size: 8,
        contentType: 'image/jpeg',
      },
    })
    expect(JSON.stringify(record())).not.toContain('abcdefgh')
  })

  it('keeps a receipt saved while another stream is open', async () => {
    const slow = openStream()
    const slowDone = service.receive(bearer, 'r1', undefined, slow.iterable)
    slow.push(Buffer.from('one'))
    await settle()

    const quick = openStream()
    const quickDone = service.receive(bearer, 'r2', undefined, quick.iterable)
    quick.push(Buffer.from('two'))
    quick.push(null)
    await quickDone

    slow.push(null)
    await slowDone
    expect(receipt('r1')?.sha256).toBe(digest('one'))
    expect(receipt('r2')?.sha256).toBe(digest('two'))
  })

  it('stores nothing from a stream that throws, and leaves an earlier receipt', async () => {
    const first = openStream()
    const firstDone = service.receive(bearer, 'r1', 'image/jpeg', first.iterable)
    first.push(Buffer.from('kept'))
    first.push(null)
    await firstDone

    const broken = openStream()
    const brokenDone = rejection(service.receive(bearer, 'r1', 'image/jpeg', broken.iterable))
    broken.push(Buffer.from('partial'))
    broken.push(new Error('aborted'))
    await expect(brokenDone).rejects.toThrow('aborted')

    expect(receipt('r1')?.sha256).toBe(digest('kept'))
  })

  it.each([
    ['a reset', () => deviceCodes.reset('client-a'), 401],
    ['a deletion', () => deviceCodes.delete('dc-a'), 401],
    ['an approval', () => deviceCodes.save({ ...record(), status: DeviceCodeStatus.Approved }), 409],
  ])('answers the refusal after %s between two chunks and stores nothing', async (_name, change, expected) => {
    const stream = openStream()
    const outcome = rejection(service.receive(bearer, 'r1', 'image/jpeg', stream.iterable))
    stream.push(Buffer.from('one'))
    await settle()
    change()
    stream.push(Buffer.from('two'))
    stream.push(null)

    expect(await outcome).toBe(expected)
    expect(deviceCodes.get('dc-a')?.evidenceUploads?.[0]?.received).toBeUndefined()
  })

  it('never pulls from the stream when the call is ineligible', async () => {
    let pulled = false
    const stream: AsyncIterable<Buffer> = {
      [Symbol.asyncIterator]: () => {
        pulled = true
        return { next: () => Promise.resolve({ done: true, value: undefined }) }
      },
    }
    expect(
      await rejection(service.receive(bearerFor({ client_id: 'x', device_code: 'nope' }), 'r1', undefined, stream))
    ).toBe(401)
    expect(await rejection(service.receive(bearer, 'unknown', undefined, stream))).toBe(404)
    deviceCodes.save({ ...record(), status: DeviceCodeStatus.Approved })
    expect(await rejection(service.receive(bearer, 'r1', undefined, stream))).toBe(409)
    expect(pulled).toBe(false)
  })
})
