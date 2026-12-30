import { HttpException } from '@nestjs/common'
import type { Request } from 'express'

import { PublicUrlService } from '../../../common/public-url/public-url.service.js'
import { AppConfig } from '../../../config/app-config.js'
import { VideoService } from './video.service.js'

const requestFrom = (host: string): Request => ({ protocol: 'http', host }) as unknown as Request
const CREATE = { client_id: 'client-a', device_code: 'device-code-a' }

const serviceFor = (env: Record<string, string> = {}) => new VideoService(new PublicUrlService(AppConfig.fromEnv(env)))

const statusOf = (call: () => unknown): number | undefined => {
  try {
    call()
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus()
    throw error
  }
  return undefined
}

describe('VideoService', () => {
  it('writes both dates as epoch seconds from the injected clock', () => {
    const now = new Date('2026-03-04T05:06:07.890Z')
    const seconds = Math.floor(now.getTime() / 1000)

    const session = serviceFor().createSession(requestFrom('localhost:3000'), CREATE, now)
    expect([session.status_date, session.created_date]).toEqual([seconds, seconds])

    const call = serviceFor().createCall('1', { client_call_id: 'c', status: 'call_ringing' }, now)
    expect(call.status_date).toBe(seconds)
  })

  it('increases the session and call counters across calls', () => {
    const service = serviceFor()
    const req = requestFrom('localhost:3000')
    const sessions = [1, 2, 3].map(
      (n) => service.createSession(req, { ...CREATE, client_id: `client-${n}` }).session_id
    )
    expect(sessions).toEqual([1, 2, 3])

    const call = { client_call_id: 'c', status: 'call_ringing' }
    expect([service.createCall('1', call).call_id, service.createCall('2', call).call_id]).toEqual([1, 2])
  })

  it('drops the scheme from the request host and from a PUBLIC_BASE_URL override', () => {
    expect(serviceFor().createSession(requestFrom('10.0.2.2:3000'), CREATE).destination_host).toBe('10.0.2.2:3000')
    expect(
      serviceFor({ PUBLIC_BASE_URL: 'https://ias.example.test/' }).createSession(requestFrom('10.0.2.2:3000'), CREATE)
        .destination_host
    ).toBe('ias.example.test')
  })

  describe('sessionIdOf', () => {
    it.each([
      ['0', 0],
      ['007', 7],
      ['9007199254740991', 9007199254740991],
    ])('accepts %s', (id, expected) => {
      expect(serviceFor().sessionIdOf(id)).toBe(expected)
    })

    it.each(['9007199254740992', '-1', '1e3', '1.0', ''])('throws 400 for %j', (id) => {
      expect(statusOf(() => serviceFor().sessionIdOf(id))).toBe(400)
    })
  })
})
