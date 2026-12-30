import { BadRequestException } from '@nestjs/common'

import type { BarcodeEntry, CardFields } from '../dto/barcodes-request.dto.js'
import { invalidParameter, isCalendarDate, text } from './request-fields.js'

const CODE_128 = 'CODE_128'
const PDF_417 = 'PDF_417'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

// The barcode route answers these two with a bare `{ invalid_request: <reason> }` body.
const refuse = (reason: 'invalid_parameter' | 'card_not_found'): never => {
  throw new BadRequestException({ invalid_request: reason })
}

const barcodesOf = (body: unknown): unknown[] => {
  const barcodes = isObject(body) ? body.barcodes : undefined
  if (!Array.isArray(barcodes)) return refuse('invalid_parameter')
  if (barcodes.length !== 2) return refuse('card_not_found')
  return barcodes
}

const entryOfType = (barcodes: unknown[], type: string): BarcodeEntry | undefined => {
  const matches = barcodes.filter((entry): entry is BarcodeEntry => isObject(entry) && entry.type === type)
  return matches.length === 1 ? matches[0] : undefined
}

const calendarDate = (value: unknown): string | undefined => {
  const date = text(value)
  return date !== undefined && isCalendarDate(date) ? date : undefined
}

/**
 * Reads the serial from the CODE_128 entry and the birthdate from the PDF_417 entry, in either order.
 * Throws a 400.
 */
export const barcodeCardFields = (body: unknown): CardFields => {
  const barcodes = barcodesOf(body)
  const csn = text(entryOfType(barcodes, CODE_128)?.value)
  const birthDate = calendarDate(entryOfType(barcodes, PDF_417)?.birthdate)
  if (!csn || !birthDate) throw new BadRequestException(invalidParameter())
  return { csn, birthDate }
}
