import { Ajv } from 'ajv'
import { createHash } from 'node:crypto'

import { FIELD_LISTS } from './field-lists.js'
import { OVERRIDES } from './overrides.js'
import { SNAPSHOT } from './snapshot.js'

type JsonSchema = Record<string, unknown>

export { SNAPSHOT }
type GeneratedSchemas = typeof SNAPSHOT

/** The generator writes the same digest, so a hand edit to the schemas no longer matches it. */
export const schemasDigest = (schemas: GeneratedSchemas['schemas']): string =>
  createHash('sha256').update(JSON.stringify(schemas)).digest('hex')

/**
 * Fields the app really declares `any`. With type-checking skipped, a type the generator cannot resolve also
 * becomes `{}`, an untyped object or a `<any>` definition, so every other such subschema is a failure.
 */
export const ANY_FIELDS = ['UserInfoResponseData#/properties/card_type']

const SCHEMA_MAPS = ['properties', 'definitions', 'patternProperties']
const SCHEMA_VALUES = ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'anyOf', 'allOf', 'oneOf']
const OBJECT_CONSTRAINTS = ['properties', 'additionalProperties', 'patternProperties']

const acceptsAnything = (schema: Record<string, unknown>): boolean =>
  Object.keys(schema).length === 0 ||
  (schema.type === 'object' && OBJECT_CONSTRAINTS.every((key) => schema[key] === undefined))

const childSchemas = (schema: Record<string, unknown>, pointer: string): [string, unknown][] => {
  const children: [string, unknown][] = []
  for (const key of SCHEMA_MAPS) {
    for (const [name, child] of Object.entries((schema[key] ?? {}) as Record<string, unknown>)) {
      children.push([`${pointer}/${key}/${name}`, child])
    }
  }
  for (const key of SCHEMA_VALUES) {
    const value = schema[key]
    if (Array.isArray(value)) value.forEach((child: unknown, i) => children.push([`${pointer}/${key}/${i}`, child]))
    else children.push([`${pointer}/${key}`, value])
  }
  return children
}

const anyDefinitions = (schema: Record<string, unknown>, pointer: string): string[] =>
  Object.keys((schema.definitions ?? {}) as Record<string, unknown>)
    .filter((name) => name.includes('<any'))
    .map((name) => `${pointer}/definitions/${name}`)

/** JSON pointers of the subschemas under `node` that accept anything: `{}`, a bare object, or a `<any>` definition. */
export const unconstrainedSubschemas = (node: unknown, pointer: string): string[] => {
  if (typeof node !== 'object' || node === null) return []
  const schema = node as Record<string, unknown>
  if (acceptsAnything(schema)) return [pointer]
  return [
    ...anyDefinitions(schema, pointer),
    ...childSchemas(schema, pointer).flatMap(([at, child]) => unconstrainedSubschemas(child, at)),
  ]
}

/** The schemas the guard validates against: generated, with the listed overrides applied to copies. */
const effectiveSchemas = (): Record<string, JsonSchema> => {
  const schemas: Record<string, JsonSchema> = {}
  for (const [name, { schema }] of Object.entries(SNAPSHOT.schemas)) schemas[name] = structuredClone(schema)
  for (const override of OVERRIDES) {
    const schema = schemas[override.type] as { required: string[]; properties: Record<string, unknown> } | undefined
    if (schema?.properties[override.field] === undefined) {
      throw new Error(`Override names ${override.type}.${override.field}, which the generated schema does not have`)
    }
    if (override.fix === 'optional') schema.required = schema.required.filter((field) => field !== override.field)
    else schema.properties[override.field] = override.fakeSends
  }
  return { ...schemas, ...structuredClone(FIELD_LISTS) }
}

const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false })
const registered = effectiveSchemas()
for (const [name, schema] of Object.entries(registered)) ajv.addSchema(schema, name)

export const SCHEMA_NAMES = Object.keys(registered)

export const violations = (schemaName: string, payload: unknown): string[] => {
  const validate = ajv.getSchema(schemaName)
  if (validate === undefined) throw new Error(`No schema named ${schemaName}`)
  if (validate(payload) === true) return []
  return (validate.errors ?? []).map((error) => `${error.instancePath || '(root)'} ${error.message ?? 'is invalid'}`)
}
