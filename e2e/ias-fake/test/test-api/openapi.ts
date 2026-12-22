import { Ajv, type ValidateFunction } from 'ajv'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

interface Schema {
  type?: string
  properties?: Record<string, { maxLength?: number; enum?: string[] }>
  [key: string]: unknown
}

interface OpenApiDocument {
  servers: { url: string }[]
  components: {
    securitySchemes: {
      iasOAuth2: { flows: { clientCredentials: { tokenUrl: string; scopes: Record<string, string> } } }
    }
    schemas: Record<string, Schema>
  }
  paths: Record<string, { post?: { responses: Record<string, unknown> } }>
}

const SPEC_PATH = new URL('../../../src/api/ias-test-api.yaml', import.meta.url)

export const spec = parse(readFileSync(SPEC_PATH, 'utf8')) as OpenApiDocument

const isCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const RFC_3339 = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i

const isDateTime = (value: string): boolean => {
  const match = RFC_3339.exec(value)
  return match !== null && isCalendarDate(match[1])
}

// A basic shape, written here rather than imported so the fake's own pattern isn't checked against itself.
const isEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

// int64 is accepted unchecked; the card e2e spec asserts incomingAddressUpdateId as a safe integer itself.
const ajv = new Ajv({
  strict: false,
  formats: { date: isCalendarDate, email: isEmail, 'date-time': isDateTime, int64: true },
})
ajv.addSchema(spec, 'spec')

const pointer = (path: string) => `spec#/paths/${path.replaceAll('~', '~0').replaceAll('/', '~1')}/post`

export const requestValidator = (path: string): ValidateFunction =>
  ajv.compile({ $ref: `${pointer(path)}/requestBody/content/application~1json/schema` })

export const responseValidator = (path: string): ValidateFunction =>
  ajv.compile({ $ref: `${pointer(path)}/responses/200/content/application~1json/schema` })

/** The property names a 200 body may carry. */
export const responseProperties = (path: string): string[] => {
  const operation = spec.paths[path]?.post as {
    responses: { '200': { content: { 'application/json': { schema: { $ref: string } } } } }
  }
  const name = operation.responses['200'].content['application/json'].schema.$ref.split('/').pop() as string
  return Object.keys(spec.components.schemas[name].properties ?? {})
}
