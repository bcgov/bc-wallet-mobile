import { BadRequestException } from '@nestjs/common'
import type { IncomingHttpHeaders } from 'node:http'

import { isRecord } from '../../../common/type-guards/is-record.js'

/** An unvalidated request object, keyed by the DTO's own fields so the compiler ties the two together. */
export type Raw<T> = Partial<Record<keyof T, unknown>>
export type IntegerRange = { min: number; max: number }

export const invalid = (description: string) =>
  new BadRequestException({ error: 'invalid_request', error_description: description })

export const hasQuery = (query: unknown): boolean => isRecord(query) && Object.keys(query).length > 0

// Read from the headers: an unparsed content type leaves `req.body` undefined though bytes were sent.
export const carriesBody = (headers: IncomingHttpHeaders): boolean =>
  Number(headers['content-length'] ?? 0) > 0 || headers['transfer-encoding'] !== undefined

/** The first key not in `known`, or undefined. Compare with `!== undefined`: an empty-string key is a hit. */
export const firstUnknownKey = (record: Record<string, unknown>, known: readonly string[]): string | undefined =>
  Object.keys(record).find((key) => !known.includes(key))

// Express also parses a form post into an object, so the media type is checked too.
export const parseJsonBody = (
  headers: IncomingHttpHeaders,
  body: unknown,
  keys: readonly string[]
): Record<string, unknown> => {
  const mediaType = headers['content-type']?.split(';')[0].trim().toLowerCase()
  if (mediaType !== 'application/json' || !isRecord(body)) throw invalid('The body must be a JSON object')
  const unknown = firstUnknownKey(body, keys)
  if (unknown !== undefined) throw invalid(`Unknown field: ${unknown}`)
  return body
}

export const isIntegerIn = (value: unknown, { min, max }: IntegerRange): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

export { isRecord } from '../../../common/type-guards/is-record.js'
