import type { DeviceAuthorizationError } from '../dto/device-authorization-response.dto.js'

export const invalidParameter = (): DeviceAuthorizationError => ({
  error: 'invalid_request',
  error_description: 'invalid_parameter',
})

export const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

export const isCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}
