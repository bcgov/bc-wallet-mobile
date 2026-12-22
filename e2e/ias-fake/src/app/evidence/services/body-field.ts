const asRecord = (body: unknown): Record<string, unknown> =>
  typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}

/** A non-blank string; a body that is not a JSON object has no fields. */
export const field = (body: unknown, name: string): string | undefined => {
  const value = asRecord(body)[name]
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

export const numberField = (body: unknown, name: string): number | undefined => {
  const value = asRecord(body)[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** The value as sent, for callers that accept more than one JSON type. */
export const rawField = (body: unknown, name: string): unknown => asRecord(body)[name]
