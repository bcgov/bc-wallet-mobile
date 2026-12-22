import type { Request } from 'express'

import { summarizeBody } from './unimplemented-route.filter.js'

const requestWith = (headers: Record<string, string | undefined>, body?: unknown): Request =>
  ({ get: (name: string) => headers[name.toLowerCase()], body }) as unknown as Request

const JSON_TYPE = { 'content-type': 'application/json' }
const firstTen = 'k0,k1,k2,k3,k4,k5,k6,k7,k8,k9'
const keysOf = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`k${i}`, i]))

describe('summarizeBody', () => {
  it.each([
    ['no content type', requestWith({}, { a: 1 }), ''],
    ['keys without a length', requestWith(JSON_TYPE, { a: 1, b: 2 }), 'body: application/json keys=[a,b]'],
    [
      'content length',
      requestWith({ ...JSON_TYPE, 'content-length': '42' }, { a: 1 }),
      'body: application/json 42B keys=[a]',
    ],
    [
      'charset stripped',
      requestWith({ 'content-type': 'application/json; charset=utf-8' }, {}),
      'body: application/json keys=[]',
    ],
    ['ten keys', requestWith(JSON_TYPE, keysOf(10)), `body: application/json keys=[${firstTen}]`],
    ['twelve keys', requestWith(JSON_TYPE, keysOf(12)), `body: application/json keys=[${firstTen},+2]`],
    ['array', requestWith(JSON_TYPE, ['x', 'y']), 'body: application/json keys=[0,1]'],
    ['buffer', requestWith(JSON_TYPE, Buffer.from('x')), 'body: application/json'],
    ['string', requestWith(JSON_TYPE, 'x'), 'body: application/json'],
    ['null', requestWith(JSON_TYPE, null), 'body: application/json'],
    ['undefined', requestWith(JSON_TYPE), 'body: application/json'],
  ])('%s', (_name, req, expected) => {
    expect(summarizeBody(req)).toBe(expected)
  })
})
