import { mergePatch, PATCH_ROUTES } from './patch-fault.js'

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

describe('mergePatch', () => {
  it('merges nested objects and keeps sibling keys', () => {
    expect(mergePatch({ a: { b: 1, c: 2 }, d: 3 }, { a: { b: 9, e: 4 } })).toEqual({ a: { b: 9, c: 2, e: 4 }, d: 3 })
  })

  it.each([
    ['an array', { a: [1, 2] }, { a: [3] }, { a: [3] }],
    ['a scalar', { a: 1 }, { a: 'x' }, { a: 'x' }],
    ['null, which leaves the key present', { a: 1, b: 2 }, { a: null }, { a: null, b: 2 }],
    ['an object over a scalar', { a: 1 }, { a: { b: 2 } }, { a: { b: 2 } }],
    ['a scalar over an object', { a: { b: 2 } }, { a: 1 }, { a: 1 }],
    ['an array over an object', { a: { b: 2 } }, { a: [1] }, { a: [1] }],
    ['a key the body lacks', { a: 1 }, { z: { y: 1 } }, { a: 1, z: { y: 1 } }],
  ])('replaces with %s', (_name, body, merge, expected) => {
    expect(mergePatch(body, merge)).toEqual(expected)
  })

  it('mutates neither argument and shares no changed object with the body', () => {
    const body = deepFreeze({ a: { b: 1 }, keep: { x: 1 } })
    const merge = deepFreeze({ a: { c: 2 } })

    const result = mergePatch(body, merge) as typeof body

    expect(result).toEqual({ a: { b: 1, c: 2 }, keep: { x: 1 } })
    expect(result).not.toBe(body)
    expect(result.a).not.toBe(body.a)
  })

  it.each([
    ['a string', 'text'],
    ['an array', [1]],
    ['undefined', undefined],
  ])('returns %s body as is', (_name, body) => {
    expect(mergePatch(body, { a: 1 })).toBe(body)
  })

  it('keeps an own __proto__ key as data and does not pollute prototypes', () => {
    const merge = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>

    const result = mergePatch({ a: 1 }, merge) as Record<string, unknown>

    expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
    expect(Object.hasOwn(result, '__proto__')).toBe(true)
    expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toEqual({ polluted: true })
    expect((result as { polluted?: unknown }).polluted).toBeUndefined()
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined()
  })

  it('merges into an own __proto__ key in the body', () => {
    const body = JSON.parse('{"__proto__":{"a":1}}') as Record<string, unknown>
    const merge = JSON.parse('{"__proto__":{"b":2}}') as Record<string, unknown>

    const result = mergePatch(body, merge)

    expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toEqual({ a: 1, b: 2 })
  })
})

describe('PATCH_ROUTES', () => {
  it('lists only routes whose response is a plain JSON object', () => {
    expect(PATCH_ROUTES).toEqual(['barcodes', 'device_authorization', 'evidence_verification_submit'])
  })
})
