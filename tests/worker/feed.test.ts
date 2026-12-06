import { describe, it, expect, beforeEach } from 'vitest'
import { env } from 'cloudflare:test'
import { Hono } from 'hono'
import { feedRouter } from '../../worker/src/routes/feed'
import { sessionMiddleware } from '../../worker/src/middleware/session'
import { applyD1Migrations, runD1Query } from './helpers/d1'

type TestEnv = { DB: D1Database; FEED_WRITE_ENABLED?: string }

function makeApp(withSession = true) {
  const app = new Hono<{
    Bindings: TestEnv
    Variables: { userId: string; sessionId: string; mode: string }
  }>()
  if (withSession) app.use('*', sessionMiddleware)
  app.route('/api/feed', feedRouter)
  return app
}

async function countPosts(): Promise<number> {
  const rows = await runD1Query<{ n: number }>(
    'SELECT COUNT(*) AS n FROM shared_posts',
  )
  return Number(rows[0]?.n ?? 0)
}

async function deletedAtOf(id: string): Promise<string | null> {
  const rows = await runD1Query<{ deleted_at: string | null }>(
    `SELECT deleted_at FROM shared_posts WHERE id='${id}'`,
  )
  return rows[0]?.deleted_at ?? null
}

/** POST a post as a brand-new visitor; returns its id + session cookie. */
async function publishAs(
  app: ReturnType<typeof makeApp>,
  body: Record<string, unknown>,
  cookie?: string,
): Promise<{ status: number; id: string; cookie: string; body: any }> {
  const res = await app.request(
    '/api/feed',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    },
    env as TestEnv,
  )
  const json = (await res.json().catch(() => ({}))) as any
  return {
    status: res.status,
    id: json?.post?.id ?? '',
    cookie: (res.headers.get('set-cookie') ?? '').split(';')[0],
    body: json,
  }
}

const VALID = {
  mainHexagramId: 1,
  changedHexagramId: 2,
  movingLine: 3,
  question: '该不该换工作',
}

describe('feed: publish payload whitelist', () => {
  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM shared_replies')
    await runD1Query('DELETE FROM shared_posts')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('rejects an unknown field with 400 unknown_field and writes nothing', async () => {
    const app = makeApp()
    const res = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...VALID, privateNote: '别看' }),
      },
      env as TestEnv,
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'unknown_field',
      field: 'privateNote',
    })
    expect(await countPosts()).toBe(0)
  })

  it('rejects a spoofed author field instead of trusting it', async () => {
    const app = makeApp()
    const res = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...VALID, userId: 'someone-else' }),
      },
      env as TestEnv,
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('unknown_field')
    expect(await countPosts()).toBe(0)
  })

  it('accepts the canonical payload and answers 201 { post }', async () => {
    const app = makeApp()
    const { status, body } = await publishAs(app, {
      ...VALID,
      summary: '乾为天，刚健之象',
      note: '记录一下',
    })
    expect(status).toBe(201)
    expect(body.post.id).toBeTruthy()
    // id only lives at post.id
    expect(body.id).toBeUndefined()
    expect(body.post.aiSummary).toBe('乾为天，刚健之象')
    expect(body.post.note).toBe('记录一下')
    expect(await countPosts()).toBe(1)
  })

  it('still accepts the legacy aiSummary key (compat matrix first row)', async () => {
    const app = makeApp()
    const { status, body } = await publishAs(app, {
      ...VALID,
      aiSummary: '旧客户端发的摘要',
    })
    expect(status).toBe(201)
    expect(body.post.aiSummary).toBe('旧客户端发的摘要')
  })

  it('stores nickname on the author row and shows it as authorNickname', async () => {
    const app = makeApp()
    const { status, body } = await publishAs(app, { ...VALID, nickname: '观象者' })
    expect(status).toBe(201)
    expect(body.post.authorNickname).toBe('观象者')
  })

  it('rejects an out-of-range hexagram id and a wrongly typed question', async () => {
    const app = makeApp()
    const bad = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...VALID, mainHexagramId: 65 }),
      },
      env as TestEnv,
    )
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('field_invalid:mainHexagramId')

    const wrongType = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...VALID, question: 42 }),
      },
      env as TestEnv,
    )
    expect(wrongType.status).toBe(400)
    expect((await wrongType.json()).error).toBe('field_invalid:question')
    expect(await countPosts()).toBe(0)
  })

  it('normalises a blank optional field to null instead of failing', async () => {
    const app = makeApp()
    const { status, body } = await publishAs(app, {
      ...VALID,
      question: '   ',
      summary: '',
    })
    expect(status).toBe(201)
    expect(body.post.question).toBeNull()
    expect(body.post.aiSummary).toBeNull()
  })

  it('rejects a missing required field', async () => {
    const app = makeApp()
    const res = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mainHexagramId: 1, movingLine: 3 }),
      },
      env as TestEnv,
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('field_missing:changedHexagramId')
  })
})

describe('feed: withdraw (DELETE /api/feed/:id)', () => {
  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM shared_replies')
    await runD1Query('DELETE FROM shared_posts')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('author withdraws: 204 with no body, then gone from detail, list and replies', async () => {
    const app = makeApp()
    const { id, cookie } = await publishAs(app, VALID)
    expect(id).toBeTruthy()

    const del = await app.request(
      `/api/feed/${id}`,
      { method: 'DELETE', headers: { cookie } },
      env as TestEnv,
    )
    expect(del.status).toBe(204)
    expect(await del.text()).toBe('')

    const detail = await app.request(`/api/feed/${id}`, {}, env as TestEnv)
    expect(detail.status).toBe(404)
    expect((await detail.json()).error).toBe('PostNotFound')
    expect(detail.headers.get('cache-control')).toBe('no-store')

    const list = await app.request('/api/feed', {}, env as TestEnv)
    const listed = (await list.json()) as { posts: unknown[] }
    expect(listed.posts).toHaveLength(0)

    const reply = await app.request(
      `/api/feed/${id}/replies`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ content: '还能回复吗' }),
      },
      env as TestEnv,
    )
    expect(reply.status).toBe(404)
  })

  it('is idempotent: a second DELETE is 204 and keeps the first deleted_at', async () => {
    const app = makeApp()
    const { id, cookie } = await publishAs(app, VALID)
    await app.request(
      `/api/feed/${id}`,
      { method: 'DELETE', headers: { cookie } },
      env as TestEnv,
    )
    const first = await deletedAtOf(id)
    expect(first).toBeTruthy()

    const again = await app.request(
      `/api/feed/${id}`,
      { method: 'DELETE', headers: { cookie } },
      env as TestEnv,
    )
    expect(again.status).toBe(204)
    expect(await deletedAtOf(id)).toBe(first)
  })

  it('another visitor gets 403 not_author and the post stays visible', async () => {
    const app = makeApp()
    const { id } = await publishAs(app, VALID)
    // A second, unrelated visitor.
    const other = await app.request('/api/feed', {}, env as TestEnv)
    const otherCookie = (other.headers.get('set-cookie') ?? '').split(';')[0]

    const del = await app.request(
      `/api/feed/${id}`,
      { method: 'DELETE', headers: { cookie: otherCookie } },
      env as TestEnv,
    )
    expect(del.status).toBe(403)
    expect((await del.json()).error).toBe('not_author')
    expect(await deletedAtOf(id)).toBeNull()

    const detail = await app.request(`/api/feed/${id}`, {}, env as TestEnv)
    expect(detail.status).toBe(200)
  })

  it('answers 404 for an unknown id', async () => {
    const app = makeApp()
    const bootstrap = await app.request('/api/feed', {}, env as TestEnv)
    const cookie = (bootstrap.headers.get('set-cookie') ?? '').split(';')[0]
    const del = await app.request(
      '/api/feed/does-not-exist',
      { method: 'DELETE', headers: { cookie } },
      env as TestEnv,
    )
    expect(del.status).toBe(404)
  })

  it('answers 401 when there is no session at all', async () => {
    // No sessionMiddleware -> c.get('userId') is undefined.
    const app = makeApp(false)
    const del = await app.request(
      '/api/feed/whatever',
      { method: 'DELETE' },
      env as TestEnv,
    )
    expect(del.status).toBe(401)
    expect((await del.json()).error).toBe('unauthenticated')
  })
})

describe('feed: FEED_WRITE_ENABLED switch', () => {
  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM shared_replies')
    await runD1Query('DELETE FROM shared_posts')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('stops publish and withdraw with 503 but keeps reads working', async () => {
    const app = makeApp()
    const off = { ...(env as TestEnv), FEED_WRITE_ENABLED: '0' }

    const post = await app.request(
      '/api/feed',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(VALID),
      },
      off,
    )
    expect(post.status).toBe(503)
    expect((await post.json()).error).toBe('feed_write_disabled')
    expect(await countPosts()).toBe(0)

    const list = await app.request('/api/feed', {}, off)
    expect(list.status).toBe(200)

    const del = await app.request('/api/feed/anything', { method: 'DELETE' }, off)
    expect(del.status).toBe(503)
  })
})
