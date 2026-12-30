import { isRecord } from './is-record.js'

describe('isRecord', () => {
  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['a string', 'text'],
    ['a number', 1],
    ['a boolean', true],
    ['an empty array', []],
    ['an array of objects', [{}]],
    ['a Buffer', Buffer.from('{}')],
  ])('refuses %s', (_name, value) => {
    expect(isRecord(value)).toBe(false)
  })

  it.each<[string, unknown]>([
    ['an empty object', {}],
    ['an object with a key', { a: 1 }],
    ['an object with no prototype', Object.create(null)],
  ])('accepts %s', (_name, value) => {
    expect(isRecord(value)).toBe(true)
  })
})
