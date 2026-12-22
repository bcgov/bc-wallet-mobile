import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type JsonSchema = Record<string, unknown>

export type GeneratedSchemas = {
  schemasSha256: string
  schemas: Record<string, { source: string; schema: JsonSchema }>
}

export const SNAPSHOT = JSON.parse(
  readFileSync(join(import.meta.dirname, 'app-schemas.json'), 'utf8')
) as GeneratedSchemas
