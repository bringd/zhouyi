/**
 * Community feed API client.
 *
 * Talks to the Cloudflare Worker backend (see `worker/README.md`).
 * The worker is configured with `FRONTEND_ORIGIN` set to the Pages
 * origin and the session cookie is `HttpOnly`, so we always send
 * `credentials: 'include'` and never read the cookie ourselves.
 *
 * URL resolution order:
 *   1. `VITE_FEED_API_BASE` env var (if set, e.g. staging vs prod)
 *   2. Same origin (Pages + Worker behind the same domain) — `''`
 *   3. Dev proxy: `http://localhost:5173/api-feed` (Vite forwards to
 *      `wrangler dev`'s `http://localhost:8787`)
 *
 * To add staging support: `wrangler.toml` should have a separate
 * `[env.staging]` block, and the Pages staging env should set
 * `VITE_FEED_API_BASE` to that worker URL.
 */

const DEV_PROXY_PATH = '/api-feed'
const DEFAULT_MODEL_PROMPT = 'deepseek-v4.1-flash' // unused, kept for typing

function getBaseUrl(): string {
  const env = (import.meta.env?.VITE_FEED_API_BASE ?? '') as string
  if (env) return env
  if (typeof window !== 'undefined' && import.meta.env?.DEV) {
    return window.location.origin + DEV_PROXY_PATH
  }
  return ''
}

// Keep the constant reachable so the import isn't tree-shaken.
void DEFAULT_MODEL_PROMPT

// ---- Types (mirror server's responses) ----
import type { HexagramId } from '@/types'
import { PUBLISH_SCHEMA, normalizePublishPayload } from '@/lib/publishPayload'

export interface SharedPost {
  id: string
  mainHexagramId: HexagramId
  changedHexagramId: HexagramId
  movingLine: 1 | 2 | 3 | 4 | 5 | 6
  question: string | null
  aiSummary: string | null
  note: string | null
  replyCount: number
  createdAt: number  // ms epoch (Drizzle integer mode 'timestamp')
  authorId: string
  authorNickname: string | null
}

export interface SharedReply {
  id: string
  content: string
  createdAt: number
  authorId: string
  authorNickname: string | null
}

export interface FeedListResponse {
  posts: SharedPost[]
  limit: number
  offset: number
}

export interface FeedDetailResponse {
  post: SharedPost
  replies: SharedReply[]
}

// ---- Public API ----

export async function listFeed(params?: { limit?: number; offset?: number }): Promise<FeedListResponse> {
  const limit = params?.limit ?? 20
  const offset = params?.offset ?? 0
  const url = `${getBaseUrl()}/api/feed?limit=${limit}&offset=${offset}`
  const res = await fetch(url, { credentials: 'include' })
  if (!res.ok) {
    throw new Error(`Failed to load feed: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<FeedListResponse>
}

export async function getPost(id: string): Promise<FeedDetailResponse> {
  const res = await fetch(`${getBaseUrl()}/api/feed/${encodeURIComponent(id)}`, {
    credentials: 'include',
  })
  if (!res.ok) {
    throw new Error(`Failed to load post: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<FeedDetailResponse>
}

export interface PublishInput {
  mainHexagramId: number
  changedHexagramId: number
  movingLine: number
  question?: string
  /** First ~280 chars of the AI reading — canonical whitelist key. */
  summary?: string
  /**
   * @deprecated Pre-1.0 clients sent `aiSummary`; the Worker still accepts it
   * as a legacy alias and stores it in the same `ai_summary` column.
   */
  aiSummary?: string
  /** Author's optional intro / context for the post. */
  note?: string
  /** Display name stored on the author's user row (max 20 chars). */
  nickname?: string
}

/** Stable error identity for the feed client; the UI switches on `code`. */
export class FeedError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.name = 'FeedError'
    this.code = code
    this.status = status
  }
}

const PUBLISH_ERROR_MESSAGES: Record<string, string> = {
  unknown_field: '发布内容里有无法识别的字段，已取消发布',
  feed_write_disabled: '社区发布暂时关闭，请稍后再试',
  unauthenticated: '请先登录后再操作',
  not_author: '只能撤回自己发布的内容',
  PostNotFound: '这条发布已不存在',
}

function messageFor(code: string, fallback: string): string {
  return PUBLISH_ERROR_MESSAGES[code] ?? fallback
}

export interface PublishResult {
  id: string
  createdAt: string | number
  post?: SharedPost
}

/**
 * Publish a post. The payload is normalised against the shared whitelist
 * (`src/data/publish-schema.json`) first, so the request body only ever
 * carries canonical keys — anything else fails locally with `unknown_field`
 * instead of reaching the Worker.
 */
export async function publishPost(input: PublishInput): Promise<PublishResult> {
  const normalized = normalizePublishPayload(input, PUBLISH_SCHEMA)
  if (!normalized.ok) {
    throw new FeedError(
      normalized.error,
      messageFor(normalized.error, '发布内容不符合格式要求'),
      0,
    )
  }
  const res = await fetch(`${getBaseUrl()}/api/feed`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalized.payload),
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    const code = err.error ?? `http_${res.status}`
    throw new FeedError(code, messageFor(code, `发布失败（${res.status}）`), res.status)
  }
  const body = (await res.json()) as
    | { post: SharedPost }
    | { id: string; createdAt: string }
  if ('post' in body && body.post) {
    return { id: body.post.id, createdAt: body.post.createdAt, post: body.post }
  }
  return body as { id: string; createdAt: string }
}

/**
 * Withdraw (soft-delete) your own post. 204 on success; repeating it is
 * idempotent. The post disappears from the list, the detail view and the
 * reply target immediately.
 */
export async function withdrawPost(id: string): Promise<void> {
  const res = await fetch(`${getBaseUrl()}/api/feed/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (res.status === 204) return
  const err = (await res.json().catch(() => ({}))) as { error?: string }
  const code = err.error ?? `http_${res.status}`
  throw new FeedError(code, messageFor(code, `撤回失败（${res.status}）`), res.status)
}

export async function addReply(postId: string, content: string): Promise<{ id: string; createdAt: string }> {
  const res = await fetch(`${getBaseUrl()}/api/feed/${encodeURIComponent(postId)}/replies`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) {
    throw new Error(`Failed to reply: ${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<{ id: string; createdAt: string }>
}

/** Quick helper for the React UI. */
export const isFeedConfigured = (): boolean => true // Worker is always configured (no BYOK key needed)
