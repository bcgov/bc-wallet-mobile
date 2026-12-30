/** A non-null object that is neither an array nor a Buffer: an unparsed body is bytes, not a JSON object. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value)
