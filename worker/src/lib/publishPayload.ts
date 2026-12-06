/**
 * Publish payload whitelist (Worker-side strict validation).
 *
 * The whitelist lives in `src/data/publish-schema.json` and is mirrored to
 * `worker/src/data/publish-schema.json` by `node scripts/sync-publish-schema.mjs`.
 *
 * The logic below is duplicated verbatim in `src/lib/publishPayload.ts`
 * (only the import line differs) so both sides normalise identically:
 *  - keys outside the whitelist (plus a field's `legacyAlias`) -> `unknown_field`
 *  - missing required field -> `field_missing:<name>`
 *  - null / blank / out-of-range / wrong type -> `field_invalid:<name>`
 *  - optional blank strings normalise to `null`; omitted optional keys stay
 *    absent from the payload (the request body must not carry them)
 */
import publishSchemaJson from '../data/publish-schema.json'

export type PublishFieldType = 'int' | 'string'

export interface PublishFieldSpec {
  name: string
  type: PublishFieldType
  required: boolean
  min?: number
  max?: number
  /** Older clients sent this key instead of `name`. Accepted, never emitted. */
  legacyAlias?: string
}

export interface PublishSchema {
  version: number
  fields: PublishFieldSpec[]
}

export type PublishPayload = Record<string, number | string | null>

export type NormalizeResult =
  | { ok: true; payload: PublishPayload }
  | { ok: false; error: string; field?: string }

export const PUBLISH_SCHEMA = publishSchemaJson as unknown as PublishSchema

function fail(error: string, field?: string): NormalizeResult {
  return field === undefined ? { ok: false, error } : { ok: false, error, field }
}

function invalid(field: string): NormalizeResult {
  return fail(`field_invalid:${field}`, field)
}

/**
 * Validate `raw` against the whitelist and return the canonical payload.
 * The result only ever contains canonical field names, trimmed strings and
 * integers within range — callers can store it as-is.
 */
export function normalizePublishPayload(
  raw: unknown,
  schema: PublishSchema,
): NormalizeResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalid('body')
  }
  const input = raw as Record<string, unknown>

  const known = new Set<string>()
  for (const spec of schema.fields) {
    known.add(spec.name)
    if (spec.legacyAlias) known.add(spec.legacyAlias)
  }
  for (const key of Object.keys(input)) {
    if (!known.has(key)) return fail('unknown_field', key)
  }

  const payload: PublishPayload = {}
  for (const spec of schema.fields) {
    const hasCanonical = Object.prototype.hasOwnProperty.call(input, spec.name)
    const hasAlias =
      spec.legacyAlias !== undefined &&
      Object.prototype.hasOwnProperty.call(input, spec.legacyAlias)
    if (hasCanonical && hasAlias) return invalid(spec.name)

    const value = hasCanonical
      ? input[spec.name]
      : hasAlias
        ? input[spec.legacyAlias as string]
        : undefined

    if (value === undefined) {
      if (spec.required) return fail(`field_missing:${spec.name}`, spec.name)
      continue
    }
    if (value === null) {
      if (spec.required) return invalid(spec.name)
      payload[spec.name] = null
      continue
    }

    if (spec.type === 'int') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        return invalid(spec.name)
      }
      if (spec.min !== undefined && value < spec.min) return invalid(spec.name)
      if (spec.max !== undefined && value > spec.max) return invalid(spec.name)
      payload[spec.name] = value
      continue
    }

    if (typeof value !== 'string') return invalid(spec.name)
    const trimmed = value.trim()
    if (trimmed.length === 0) {
      if (spec.required) return invalid(spec.name)
      payload[spec.name] = null
      continue
    }
    if (spec.max !== undefined && trimmed.length > spec.max) {
      return invalid(spec.name)
    }
    payload[spec.name] = trimmed
  }

  return { ok: true, payload }
}

/**
 * Withdraw permission: the session user must be the post's author.
 * Legacy rows with no author (`user_id IS NULL`) can never be withdrawn.
 * This is the only source of author identity — never a body/query field.
 */
export function isAuthor(
  postUserId: string | null | undefined,
  sessionUserId: string | null | undefined,
): boolean {
  return (
    typeof postUserId === 'string' &&
    postUserId.length > 0 &&
    postUserId === sessionUserId
  )
}
