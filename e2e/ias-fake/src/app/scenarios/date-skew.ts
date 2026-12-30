export const skewedHttpDate = (minutes: number, now = Date.now()): string =>
  new Date(now + minutes * 60_000).toUTCString()
