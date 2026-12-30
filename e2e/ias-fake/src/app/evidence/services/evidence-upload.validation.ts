import type { DeclaredUpload } from '../dto/evidence-upload.dto.js'
import { invalidParameter } from '../errors/evidence.error.js'
import { field, numberField, rawField } from './body-field.js'

const isPresentDate = (value: unknown): boolean =>
  (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.trim() !== '')

const optionalLabel = (body: unknown): Pick<DeclaredUpload, 'label'> => {
  const label = rawField(body, 'label')
  return typeof label === 'string' ? { label } : {}
}

const required = <T>(value: T | undefined, message: string): T => {
  if (value === undefined) throw invalidParameter(message)
  return value
}

const assertDate = (body: unknown, message: string): void => {
  if (!isPresentDate(rawField(body, 'date'))) throw invalidParameter(message)
}

const contentLengthOf = (body: unknown, message: string, isAccepted: (length: number) => boolean): number => {
  const length = required(numberField(body, 'content_length'), message)
  if (!isAccepted(length)) throw invalidParameter(message)
  return length
}

/** The checks run in this order, so the first failing field names the 400. */
export const photoDeclaration = (body: unknown): DeclaredUpload => {
  assertDate(body, 'date is null')
  const sha256 = required(field(body, 'sha256'), 'sha256 is null')
  const contentType = required(field(body, 'content_type'), 'content_type is null')
  const contentLength = contentLengthOf(body, 'content_length is null', (length) => length !== 0)
  return { ...optionalLabel(body), declared: { contentType, contentLength, sha256 } }
}

export const videoDeclaration = (body: unknown): DeclaredUpload => {
  if (rawField(body, 'content_type') !== 'video/mp4') throw invalidParameter('invalid content type')
  assertDate(body, 'invalid date')
  const contentLength = contentLengthOf(body, 'invalid data', (length) => length > 0)
  const sha256 = field(body, 'sha256')
  return { declared: { contentType: 'video/mp4', contentLength, ...(sha256 === undefined ? {} : { sha256 }) } }
}

export const documentDeclarations = (body: unknown): DeclaredUpload[] => {
  if (field(body, 'number') === undefined) throw invalidParameter('number is null or empty')
  const images = rawField(body, 'images')
  if (!Array.isArray(images) || images.length === 0) throw invalidParameter('images is null or empty')
  return images.map((image: unknown) => photoDeclaration(image))
}
