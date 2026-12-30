import { skewedHttpDate } from './date-skew.js'

describe('skewedHttpDate', () => {
  const now = Date.UTC(2026, 11, 7, 12, 0, 30)

  it.each([
    [6, 'Mon, 07 Dec 2026 12:06:30 GMT'],
    [-6, 'Mon, 07 Dec 2026 11:54:30 GMT'],
    [1440, 'Tue, 08 Dec 2026 12:00:30 GMT'],
    [-1440, 'Sun, 06 Dec 2026 12:00:30 GMT'],
  ])('shifts %i minutes to the second, in HTTP-date format', (minutes, expected) => {
    expect(skewedHttpDate(minutes, now)).toBe(expected)
  })

  it('reads the real clock when no time is given', () => {
    expect(Math.abs(Date.parse(skewedHttpDate(10)) - (Date.now() + 600_000))).toBeLessThan(2000)
  })
})
