import { firstUnknownKey, invalid, isRecord } from './parser-support.js'

export type SelectorName = 'client_id' | 'usercode' | 'global' | 'unattributed'
export type Selector = { name: SelectorName; value: string }

const TRUE_ONLY: ReadonlySet<SelectorName> = new Set(['global', 'unattributed'])

const giveOneOf = (allowed: readonly SelectorName[]) => invalid(`give one of ${allowed.join(', ')}`)

const soleSelectorName = (
  query: Record<string, unknown>,
  allowed: readonly SelectorName[],
  required: boolean
): SelectorName | undefined => {
  const unknown = firstUnknownKey(query, allowed)
  if (unknown !== undefined) throw invalid(`unknown query parameter: ${unknown}`)
  const keys = Object.keys(query)
  if (keys.length > 1) throw giveOneOf(allowed)
  if (keys.length === 0 && required) throw giveOneOf(allowed)
  return keys[0] as SelectorName | undefined
}

const selectorValue = (name: SelectorName, value: unknown): string => {
  if (typeof value !== 'string' || value === '') throw invalid(`${name} must be a single non-empty value`)
  if (TRUE_ONLY.has(name) && value !== 'true') throw invalid(`${name} accepts only true`)
  return value
}

/** Accepts only the allowed selectors, each at most once, and never more than one. */
export const parseSelector = (
  query: unknown,
  allowed: readonly SelectorName[],
  required: boolean
): Selector | undefined => {
  if (!isRecord(query)) throw invalid('the query string is not readable')
  const name = soleSelectorName(query, allowed, required)
  if (name === undefined) return undefined
  return { name, value: selectorValue(name, query[name]) }
}
