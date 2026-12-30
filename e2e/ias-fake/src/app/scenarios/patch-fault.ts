import { IasRoute } from '../../common/route-name/route-name.decorator.js'
import { isRecord } from '../../common/type-guards/is-record.js'
import { EvidenceRoute } from '../evidence/evidence.routes.js'

/** Routes whose real response is a plain JSON object: never a signed or encrypted one. */
export const PATCH_ROUTES: readonly string[] = [
  IasRoute.Barcodes,
  IasRoute.DeviceAuthorization,
  EvidenceRoute.VerificationSubmit,
]

/**
 * Deep-merges `merge` into a copy of `body`: nested objects merge, any other value (an array, `null`)
 * replaces. Neither argument is mutated, because handlers may return shared constants.
 */
export const mergePatch = (body: unknown, merge: Record<string, unknown>): unknown => {
  if (!isRecord(body)) return body
  // A Map and `fromEntries` define own keys, so a `__proto__` key from `JSON.parse` stays plain data.
  const merged = new Map<string, unknown>(Object.entries(body))
  for (const [key, patch] of Object.entries(merge)) {
    const current = merged.get(key)
    merged.set(key, isRecord(current) && isRecord(patch) ? mergePatch(current, patch) : patch)
  }
  return Object.fromEntries(merged)
}
