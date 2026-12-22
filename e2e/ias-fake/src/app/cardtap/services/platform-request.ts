import type { IncomingHttpHeaders } from 'node:http'

import { APP_PLATFORMS, AppPlatform } from '../../../common/store/app-version.store.js'
import {
  carriesBody,
  firstUnknownKey,
  hasQuery,
  invalid,
  isRecord,
  parseJsonBody,
} from '../../scenarios/services/parser-support.js'

const isPlatform = (value: unknown): value is AppPlatform => (APP_PLATFORMS as readonly unknown[]).includes(value)

const parsePlatforms = (os: unknown): readonly AppPlatform[] => {
  if (os === undefined) return APP_PLATFORMS
  if (!isPlatform(os)) throw invalid(`os must be one of ${APP_PLATFORMS.join(', ')}`)
  return [os]
}

const parseClearQuery = (query: unknown): readonly AppPlatform[] => {
  if (!isRecord(query)) throw invalid('the query string is not readable')
  const unknown = firstUnknownKey(query, ['os'])
  if (unknown !== undefined) throw invalid(`Unknown query parameter: ${unknown}`)
  return parsePlatforms(query.os)
}

/** @throws BadRequestException for a query string, a non-JSON body, an unknown key or an unknown os. */
export const parsePlatformPut = (
  query: unknown,
  headers: IncomingHttpHeaders,
  body: unknown,
  keys: readonly string[]
): { platforms: readonly AppPlatform[]; fields: Record<string, unknown> } => {
  if (hasQuery(query)) {
    throw invalid('PUT takes its platform in the body, not the query string')
  }
  const fields = parseJsonBody(headers, body, keys)
  return { platforms: parsePlatforms(fields.os), fields }
}

/** @throws BadRequestException for a body, an unknown parameter or an unknown os. */
export const parsePlatformDelete = (query: unknown, headers: IncomingHttpHeaders): readonly AppPlatform[] => {
  // A platform named in a body would otherwise be ignored, and both acted on.
  if (carriesBody(headers)) {
    throw invalid('DELETE takes its platform in the query string, not a body')
  }
  return parseClearQuery(query)
}
