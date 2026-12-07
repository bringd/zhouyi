/**
 * Divination records API client.
 *
 * Talks to the Cloudflare Worker's `/api/records` routes
 * (`worker/src/routes/records.ts`). The Worker mounts
 * `sessionMiddleware` on `/api/*`, so the very first call mints a
 * guest session (HttpOnly cookie) — no login required.
 *
 * URL resolution mirrors `src/lib/feed.ts`:
 *   1. `VITE_FEED_API_BASE` env var (staging override)
 *   2. Dev: same origin — `vite.config.ts` proxies `/api/records` → :8787
 *   3. Prod: same origin; the Pages middleware forwards to the Worker
 *      and keeps its HttpOnly guest session on the Pages host.
 *
 * Wire-format note: the Worker returns Drizzle `timestamp`-mode columns
 * as JS `Date`s, and `Response.json()` surfaces them as ISO-8601
 * strings. Every timestamp is normalised to epoch-ms on the way in so
 * callers always see `createdAt: number`.
 *
 */

import { isClientKey } from '@/lib/clientKey'

export type RecordSource = 'local' | 'cloud'

export type RecordType = 'three-number' | 'daily'

export interface CloudRecord {
  id: string
  type: RecordType
  question: string | null
  /** Decoded from the Worker's `numbers_json` column. */
  numbers: [number, number, number] | null
  region: string | null
  timezone: string | null
  mainHexagramId: number
  movingLine: number
  changedHexagramId: number
  aiInterpretation: string | null
  userNote: string | null
  /**
   * 幂等键（RFC 4122 UUID）。服务端补键或浏览器自带键都会回传；
   * 未回填的历史行为 `null`。
   */
  clientKey: string | null
  /** true = 没有 clientKey 的历史行，只能走旧 `/api/records/:id` 路径。 */
  legacy: boolean
  /** epoch ms */
  createdAt: number
  /** epoch ms */
  updatedAt: number
}

export interface CloudRecordInput {
  type: RecordType
  question?: string
  numbers?: [number, number, number]
  region?: string
  timezone?: string
  mainHexagramId: number
  movingLine: number
  changedHexagramId: number
  aiInterpretation?: string
  userNote?: string
  /**
   * 幂等键。省略时由服务端补一个（兼容旧客户端），但那样重发就不去重了，
   * 所以「收藏到云端」总是带上它（见 `src/lib/clientKey.ts`）。
   */
  clientKey?: string
}

export interface SavedRecordRef {
  id: string
  /** epoch ms (normalised from the Worker's ISO string) */
  createdAt: number
  /** 服务端最终采用的幂等键；旧响应形状里没有则为 null。 */
  clientKey: string | null
}

/** Raw row shape as it comes over the wire (timestamps may be strings). */
interface RawRecord {
  id: string
  type?: string
  question?: string | null
  numbersJson?: string | null
  numbers_json?: string | null
  region?: string | null
  timezone?: string | null
  mainHexagramId?: number
  main_hexagram_id?: number
  movingLine?: number
  moving_line?: number
  changedHexagramId?: number
  changed_hexagram_id?: number
  aiInterpretation?: string | null
  ai_interpretation?: string | null
  userNote?: string | null
  user_note?: string | null
  clientKey?: string | null
  client_key?: string | null
  legacy?: boolean
  createdAt?: string | number | null
  created_at?: string | number | null
  updatedAt?: string | number | null
  updated_at?: string | number | null
}

function getBaseUrl(): string {
  const env = (import.meta.env?.VITE_FEED_API_BASE ?? '') as string
  if (env) return env
  return ''
}

/** 带稳定 `code` 的请求失败——UI 按 `code` 分支，而不是按文案。 */
export class RecordsError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'RecordsError'
    this.code = code
    this.status = status
  }
}

/** Worker 的稳定错误码 → 用户可读文案。 */
export const RECORDS_ERROR_MESSAGES: Record<string, string> = {
  records_write_disabled: '云端卦册暂时关闭写入，请稍后再试',
  unauthenticated: '请先登录后再操作',
  record_not_found: '这条记录已不存在',
  RecordNotFound: '这条记录已不存在',
  immutable_field: '这条记录里有不能修改的字段，已取消保存',
  field_invalid: '填写的内容不符合要求，已取消保存',
  ValidationError: '记录内容不符合要求，已取消保存',
}

/**
 * 错误文案。带上状态码（`（HTTP 503）`）便于排查，也保证旧的
 * `/HTTP 5\d\d/` 断言继续成立。
 */
export function messageForRecordsError(
  code: string,
  fallback: string,
  status?: number,
): string {
  const friendly = RECORDS_ERROR_MESSAGES[code]
  if (!friendly) return fallback
  return typeof status === 'number' ? `${friendly}（HTTP ${status}）` : friendly
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(getBaseUrl() + path, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    // 读一次错误体拿稳定 code；网关 502 之类非 JSON 体则按状态码兜底。
    let code = ''
    try {
      const body = (await res.json()) as { error?: unknown } | null
      if (body && typeof body.error === 'string') code = body.error
    } catch {
      code = ''
    }
    throw new RecordsError(
      code || `http_${res.status}`,
      messageForRecordsError(
        code,
        `HTTP ${res.status} ${res.statusText}`.trim(),
        res.status,
      ),
      res.status,
    )
  }
  return res
}

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

// ---- Normalisation helpers --------------------------------------------------

/**
 * Any epoch-ms timestamp the app can produce is far above 1e12
 * (2001-09-09). Legacy local rows written with `Math.floor(Date.now()/1000)`
 * are ~1000x smaller and would otherwise render as 1970.
 */
const SECONDS_THRESHOLD = 1e12

function normaliseEpochNumber(value: number): number {
  if (value > 0 && value < SECONDS_THRESHOLD) return value * 1000
  return value
}

function toEpochMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return normaliseEpochNumber(value)
  }
  if (typeof value === 'string' && value !== '') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
    const asNumber = Number(value)
    if (Number.isFinite(asNumber)) return normaliseEpochNumber(asNumber)
  }
  return 0
}

function parseNumbers(raw: unknown): [number, number, number] | null {
  let decoded: unknown = raw
  if (typeof raw === 'string') {
    try {
      decoded = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (
    Array.isArray(decoded) &&
    decoded.length === 3 &&
    decoded.every((n) => typeof n === 'number' && Number.isFinite(n))
  ) {
    return decoded as [number, number, number]
  }
  return null
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normaliseType(value: unknown): RecordType {
  return value === 'daily' ? 'daily' : 'three-number'
}

/** Wire row → `CloudRecord`. Never throws on a malformed row. */
export function normaliseRecord(raw: RawRecord): CloudRecord {
  const createdAt = toEpochMs(raw.createdAt ?? raw.created_at)
  const keyCandidate = raw.clientKey ?? raw.client_key
  const clientKey = isClientKey(keyCandidate) ? keyCandidate : null
  return {
    id: String(raw.id ?? ''),
    type: normaliseType(raw.type),
    question: asNullableString(raw.question),
    numbers: parseNumbers(raw.numbersJson ?? raw.numbers_json),
    region: asNullableString(raw.region),
    timezone: asNullableString(raw.timezone),
    mainHexagramId: asNumber(raw.mainHexagramId ?? raw.main_hexagram_id),
    movingLine: asNumber(raw.movingLine ?? raw.moving_line),
    changedHexagramId: asNumber(
      raw.changedHexagramId ?? raw.changed_hexagram_id,
    ),
    aiInterpretation: asNullableString(
      raw.aiInterpretation ?? raw.ai_interpretation,
    ),
    userNote: asNullableString(raw.userNote ?? raw.user_note),
    clientKey,
    // 服务端 `legacy = client_key IS NULL`；这里以「键是否可用」为准，
    // 避免脏键被当成已回填行去走 by-client-key 路径。
    legacy: clientKey === null,
    createdAt,
    updatedAt: toEpochMs(raw.updatedAt ?? raw.updated_at) || createdAt,
  }
}

// ---- Public API -------------------------------------------------------------

/**
 * List the current session's records, newest first.
 *
 * Throws on network failure or a non-2xx response; callers are expected
 * to render a degraded (local-only) view rather than block the page.
 */
export async function listCloudRecords(params?: {
  limit?: number
  offset?: number
}): Promise<CloudRecord[]> {
  const limit = params?.limit ?? 50
  const offset = params?.offset ?? 0
  const res = await request(
    `/api/records?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`,
  )
  const body = await readJson<{ records?: RawRecord[] }>(res)
  const rows = Array.isArray(body.records) ? body.records : []
  return rows.map(normaliseRecord)
}

/**
 * Save one record to the cloud.
 *
 * 带 `clientKey` 时是幂等的：同键重发拿到 `200` 与既有行，不会多出一条。
 * 响应同时兼容两种形状——旧的顶层 `{ id, createdAt }` 与新的
 * `{ id, createdAt, clientKey, record }`。
 */
export async function saveCloudRecord(
  input: CloudRecordInput,
): Promise<SavedRecordRef> {
  const res = await request('/api/records', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  const body = await readJson<{
    id?: string
    createdAt?: string | number
    clientKey?: string | null
    record?: RawRecord
  }>(res)
  const row = body.record
  const keyCandidate = body.clientKey ?? row?.clientKey ?? row?.client_key
  return {
    id: String(body.id ?? row?.id ?? ''),
    createdAt: toEpochMs(body.createdAt ?? row?.createdAt ?? row?.created_at),
    clientKey: isClientKey(keyCandidate) ? keyCandidate : null,
  }
}

/** Update the user note on one cloud record. */
export async function updateCloudRecordNote(
  id: string,
  note: string,
): Promise<CloudRecord> {
  const res = await request(`/api/records/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ userNote: note }),
  })
  return normaliseRecord(await readJson<RawRecord>(res))
}

/** Delete one cloud record. Resolves on 204. */
export async function deleteCloudRecord(id: string): Promise<void> {
  await request(`/api/records/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// ---- by-client-key 路径（已回填 clientKey 的行优先走这里） ------------------

/** `PATCH /api/records/by-client-key/:clientKey` 允许的四个字段。 */
export interface CloudRecordPatch {
  question?: string | null
  aiInterpretation?: string | null
  userNote?: string | null
  movingLine?: number
}

function byClientKeyPath(clientKey: string): string {
  return `/api/records/by-client-key/${encodeURIComponent(clientKey)}`
}

function notFound(): RecordsError {
  return new RecordsError(
    'record_not_found',
    messageForRecordsError('record_not_found', 'HTTP 404 Not Found', 404),
    404,
  )
}

/**
 * Read one keyed record. 只返回带键的行；未登录 / 非本人 / 不存在都抛
 * `RecordsError{code:'record_not_found'}`（同一个形状，调用方无法区分）。
 */
export async function getCloudRecordByClientKey(
  clientKey: string,
): Promise<CloudRecord> {
  const res = await request(byClientKeyPath(clientKey))
  const body = await readJson<{ record?: RawRecord }>(res)
  if (!body.record) throw notFound()
  return normaliseRecord(body.record)
}

/**
 * Patch one keyed record. 只能改 `question` / `aiInterpretation` /
 * `userNote` / `movingLine`；传其他字段服务端回 `immutable_field`。
 */
export async function updateCloudRecordByClientKey(
  clientKey: string,
  patch: CloudRecordPatch,
): Promise<CloudRecord> {
  const res = await request(byClientKeyPath(clientKey), {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
  const body = await readJson<{ record?: RawRecord }>(res)
  if (!body.record) throw notFound()
  return normaliseRecord(body.record)
}

/** Delete one keyed record. Resolves on 204；重复删除抛 `record_not_found`。 */
export async function deleteCloudRecordByClientKey(
  clientKey: string,
): Promise<void> {
  await request(byClientKeyPath(clientKey), { method: 'DELETE' })
}
