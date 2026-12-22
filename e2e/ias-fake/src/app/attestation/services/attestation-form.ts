import { AttestationError } from '../errors/attestation.error.js'

const FORM_FIELDS = ['client_id', 'device_code', 'attestation', 'client_assertion_type', 'client_assertion'] as const

export type Form = Record<(typeof FORM_FIELDS)[number], string>

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/**
 * Every field must be a non-empty string; `client_assertion` and its type are never inspected.
 * @throws AttestationError 400 for a missing or empty field.
 */
export const readForm = (body: unknown): Form => {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  if (!FORM_FIELDS.every((name) => isText(fields[name]))) throw new AttestationError(400)
  return fields as Form
}
