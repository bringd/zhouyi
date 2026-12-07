import { describe, it, expect, beforeEach } from 'vitest'
import { env } from 'cloudflare:test'
import { Hono } from 'hono'
import { recordsRouter } from '../../worker/src/routes/records'
import { sessionMiddleware } from '../../worker/src/middleware/session'
import { applyD1Migrations, runD1Query } from './helpers/d1'

type TestEnv = { DB: D1Database; RECORDS_WRITE_ENABLED?: string }

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** v4 keys (browser-generated shape). */
const KEY_A = '11111111-1111-4111-8111-111111111111'
const KEY_B = '22222222-2222-4222-8222-222222222222'
/** v5 key — the shape `scripts/backfill-client-keys.mjs` writes. */
const KEY_V5 = '33333333-3333-5333-8333-333333333333'

const INVALID_KEYS = [
  'not-a-uuid',
  '11111111-1111-4111-8111-11111111111A', // uppercase hex
  '11111111-1111-6111-8111-111111111111', // version 6
  '11111111-1111-4111-c111-111111111111', // bad variant nibble
  '11111111111141118111111111111111', // no dashes
  '',
]

const BASE = {
  type: 'three-number',
  mainHexagramId: 1,
  movingLine: 3,
  changedHexagramId: 2,
  question: '该不该换工作',
}

function makeApp(withSession = true) {
  const app = new Hono<{
    Bindings: TestEnv
    Variables: { userId: string; sessionId: string; mode: string }
  }>()
  if (withSession) app.use('*', sessionMiddleware)
  app.route('/api/records', recordsRouter)
  return app
}

interface CallResult {
  status: number
  json: any
  text: string
  cookie: string
}

async function call(
  app: ReturnType<typeof makeApp>,
  path: string,
  init?: { method?: string; body?: unknown },
  cookie?: string,
  envOverride?: TestEnv,
): Promise<CallResult> {
  const res = await app.request(
    path,
    {
      method: init?.method ?? 'GET',
      headers: {
        ...(init?.body !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    },
    envOverride ?? (env as TestEnv),
  )
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  return {
    status: res.status,
    json,
    text,
    cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] || (cookie ?? ''),
  }
}

async function createRecord(
  app: ReturnType<typeof makeApp>,
  cookie: string | undefined,
  extra: Record<string, unknown> = {},
  envOverride?: TestEnv,
): Promise<CallResult> {
  return call(
    app,
    '/api/records',
    { method: 'POST', body: { ...BASE, ...extra } },
    cookie,
    envOverride,
  )
}

async function countRecords(): Promise<number> {
  const rows = await runD1Query<{ n: number }>('SELECT COUNT(*) AS n FROM records')
  return Number(rows[0]?.n ?? 0)
}

async function clientKeyOf(id: string): Promise<string | null> {
  const rows = await runD1Query<{ client_key: string | null }>(
    `SELECT client_key FROM records WHERE id='${id}'`,
  )
  return rows[0]?.client_key ?? null
}

describe('records: POST clientKey + idempotency', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('mints a clientKey when an old client omits it, keeping the legacy response shape', async () => {
    const res = await createRecord(app, undefined)
    expect(res.status).toBe(201)
    expect(typeof res.json.id).toBe('string')
    expect(typeof res.json.createdAt).toBe('string')
    expect(res.json.clientKey).toMatch(UUID_RE)
    expect(res.json.record.clientKey).toBe(res.json.clientKey)
    expect(res.json.record.legacy).toBe(false)
    // Legacy fields survive untouched.
    expect(res.json.record.numbersJson).toBeNull()
    expect(typeof res.json.record.userId).toBe('string')
    expect(await clientKeyOf(res.json.id)).toBe(res.json.clientKey)
  })

  it('stores a client-supplied key', async () => {
    const res = await createRecord(app, undefined, { clientKey: KEY_A })
    expect(res.status).toBe(201)
    expect(res.json.clientKey).toBe(KEY_A)
    expect(await clientKeyOf(res.json.id)).toBe(KEY_A)
  })

  it('is idempotent for the same user + same key (200, one row, createdAt kept)', async () => {
    const first = await createRecord(app, undefined, { clientKey: KEY_A })
    expect(first.status).toBe(201)
    const second = await createRecord(app, first.cookie, { clientKey: KEY_A })
    expect(second.status).toBe(200)
    expect(second.json.record.id).toBe(first.json.record.id)
    expect(second.json.record.createdAt).toBe(first.json.record.createdAt)
    expect(second.json.record.updatedAt >= first.json.record.updatedAt).toBe(true)
    expect(await countRecords()).toBe(1)
  })

  it('lets two different users share one key', async () => {
    const a = await createRecord(app, undefined, { clientKey: KEY_A })
    const b = await createRecord(app, undefined, { clientKey: KEY_A })
    expect(a.status).toBe(201)
    expect(b.status).toBe(201)
    expect(a.json.record.id).not.toBe(b.json.record.id)
    expect(await countRecords()).toBe(2)
  })

  it('accepts a v5 key (backfill shape)', async () => {
    const res = await createRecord(app, undefined, { clientKey: KEY_V5 })
    expect(res.status).toBe(201)
    expect(res.json.clientKey).toBe(KEY_V5)
  })

  it('rejects a non-uuid clientKey with ValidationError and writes nothing', async () => {
    for (const clientKey of INVALID_KEYS) {
      const res = await createRecord(app, undefined, { clientKey })
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('ValidationError')
      expect(res.json.details).toBeDefined()
    }
    expect(await countRecords()).toBe(0)
  })

  it('still validates the other fields', async () => {
    const res = await call(
      app,
      '/api/records',
      { method: 'POST', body: { type: 'three-number', mainHexagramId: 1 } },
      undefined,
    )
    expect(res.status).toBe(400)
    expect(res.json.error).toBe('ValidationError')
    expect(await countRecords()).toBe(0)
  })
})

describe('records: list + legacy rows', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('marks keyed rows and un-backfilled rows differently', async () => {
    const keyed = await createRecord(app, undefined, { clientKey: KEY_A })
    const legacy = await createRecord(app, keyed.cookie)
    await runD1Query(
      `UPDATE records SET client_key = NULL WHERE id='${legacy.json.id}'`,
    )

    const list = await call(app, '/api/records', undefined, keyed.cookie)
    expect(list.status).toBe(200)
    expect(list.json.limit).toBe(50)
    expect(list.json.offset).toBe(0)
    const rows = list.json.records as any[]
    expect(rows).toHaveLength(2)
    const keyedRow = rows.find((r) => r.id === keyed.json.id)
    const legacyRow = rows.find((r) => r.id === legacy.json.id)
    expect(keyedRow.clientKey).toBe(KEY_A)
    expect(keyedRow.legacy).toBe(false)
    expect(legacyRow.clientKey).toBeNull()
    expect(legacyRow.legacy).toBe(true)
  })

  it('only lists the current session rows', async () => {
    const mine = await createRecord(app, undefined, { clientKey: KEY_A })
    await createRecord(app, undefined, { clientKey: KEY_B })
    const list = await call(app, '/api/records', undefined, mine.cookie)
    expect(list.json.records).toHaveLength(1)
    expect(list.json.records[0].id).toBe(mine.json.id)
  })
})

describe('records: by-client-key read', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('returns the keyed row to its owner with decoded numbers', async () => {
    const created = await createRecord(app, undefined, {
      clientKey: KEY_A,
      numbers: [3, 7, 9],
    })
    const res = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      created.cookie,
    )
    expect(res.status).toBe(200)
    expect(res.json.record.id).toBe(created.json.id)
    expect(res.json.record.clientKey).toBe(KEY_A)
    expect(res.json.record.legacy).toBe(false)
    expect(res.json.record.numbers).toEqual([3, 7, 9])
    expect(res.json.record.numbersJson).toBe('[3,7,9]')
  })

  it('answers the same 404 for an unknown key and for another user key', async () => {
    const owner = await createRecord(app, undefined, { clientKey: KEY_A })
    const other = await createRecord(app, undefined, { clientKey: KEY_B })

    const unknown = await call(
      app,
      '/api/records/by-client-key/44444444-4444-4444-8444-444444444444',
      undefined,
      owner.cookie,
    )
    const foreign = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      other.cookie,
    )
    expect(unknown.status).toBe(404)
    expect(foreign.status).toBe(404)
    expect(unknown.json).toEqual({ error: 'record_not_found' })
    expect(foreign.json).toEqual(unknown.json)
  })

  it('treats a non-uuid param as a miss, not a 400', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const res = await call(
      app,
      '/api/records/by-client-key/007',
      undefined,
      created.cookie,
    )
    expect(res.status).toBe(404)
    expect(res.json).toEqual({ error: 'record_not_found' })
  })

  it('answers 401 without a session', async () => {
    const noSession = makeApp(false)
    const res = await call(noSession, `/api/records/by-client-key/${KEY_A}`)
    expect(res.status).toBe(401)
    expect(res.json).toEqual({ error: 'unauthenticated' })
  })
})

describe('records: by-client-key patch', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('updates the four patchable fields and refreshes updatedAt', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const res = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      {
        method: 'PATCH',
        body: {
          question: '改问：要不要搬去成都',
          aiInterpretation: '新的解读',
          userNote: '后来应验了',
          movingLine: 5,
        },
      },
      created.cookie,
    )
    expect(res.status).toBe(200)
    expect(res.json.record.question).toBe('改问：要不要搬去成都')
    expect(res.json.record.aiInterpretation).toBe('新的解读')
    expect(res.json.record.userNote).toBe('后来应验了')
    expect(res.json.record.movingLine).toBe(5)
    expect(res.json.record.clientKey).toBe(KEY_A)
    expect(res.json.record.updatedAt >= created.json.record.updatedAt).toBe(true)
  })

  it('clears a text field with null', async () => {
    const created = await createRecord(app, undefined, {
      clientKey: KEY_A,
      userNote: '先写一条',
    })
    const res = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'PATCH', body: { userNote: null } },
      created.cookie,
    )
    expect(res.status).toBe(200)
    expect(res.json.record.userNote).toBeNull()
  })

  it('rejects an immutable field without touching the row', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    for (const body of [
      { type: 'daily' },
      { id: 'hacked' },
      { clientKey: KEY_B },
      { mainHexagramId: 2 },
      { createdAt: '2020-01-01T00:00:00.000Z' },
    ]) {
      const res = await call(
        app,
        `/api/records/by-client-key/${KEY_A}`,
        { method: 'PATCH', body },
        created.cookie,
      )
      expect(res.status).toBe(400)
      expect(res.json.error).toBe('immutable_field')
      expect(typeof res.json.field).toBe('string')
    }
    const read = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      created.cookie,
    )
    expect(read.json.record.type).toBe('three-number')
    expect(read.json.record.clientKey).toBe(KEY_A)
  })

  it('rejects an out-of-range or mistyped value', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ movingLine: 9 }, 'movingLine'],
      [{ movingLine: '3' }, 'movingLine'],
      [{ userNote: 123 }, 'userNote'],
      [{ question: 'x'.repeat(501) }, 'question'],
    ]
    for (const [body, field] of cases) {
      const res = await call(
        app,
        `/api/records/by-client-key/${KEY_A}`,
        { method: 'PATCH', body },
        created.cookie,
      )
      expect(res.status).toBe(400)
      expect(res.json).toEqual({ error: 'field_invalid', field })
    }
  })

  it('answers 404 for another user key and leaves the row alone', async () => {
    const owner = await createRecord(app, undefined, {
      clientKey: KEY_A,
      userNote: '原文',
    })
    const other = await createRecord(app, undefined, { clientKey: KEY_B })
    const res = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'PATCH', body: { userNote: '被改写' } },
      other.cookie,
    )
    expect(res.status).toBe(404)
    expect(res.json).toEqual({ error: 'record_not_found' })
    const read = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      owner.cookie,
    )
    expect(read.json.record.userNote).toBe('原文')
  })

  it('answers 401 without a session', async () => {
    const noSession = makeApp(false)
    const res = await call(noSession, `/api/records/by-client-key/${KEY_A}`, {
      method: 'PATCH',
      body: { userNote: 'x' },
    })
    expect(res.status).toBe(401)
    expect(res.json).toEqual({ error: 'unauthenticated' })
  })
})

describe('records: by-client-key delete', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('deletes for the owner (204, empty body) and answers 404 on a repeat', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const first = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'DELETE' },
      created.cookie,
    )
    expect(first.status).toBe(204)
    expect(first.text).toBe('')
    const second = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'DELETE' },
      created.cookie,
    )
    expect(second.status).toBe(404)
    expect(second.json).toEqual({ error: 'record_not_found' })
    expect(await countRecords()).toBe(0)
  })

  it('refuses to delete another user row', async () => {
    const owner = await createRecord(app, undefined, { clientKey: KEY_A })
    const other = await createRecord(app, undefined, { clientKey: KEY_B })
    const res = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'DELETE' },
      other.cookie,
    )
    expect(res.status).toBe(404)
    expect(res.json).toEqual({ error: 'record_not_found' })
    const read = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      owner.cookie,
    )
    expect(read.status).toBe(200)
  })
})

describe('records: legacy id path', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('keeps the old contract and only adds clientKey / legacy', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const id = created.json.id as string

    const read = await call(app, `/api/records/${id}`, undefined, created.cookie)
    expect(read.status).toBe(200)
    expect(read.json.id).toBe(id)
    expect(read.json.type).toBe('three-number')
    expect(typeof read.json.userId).toBe('string')
    expect(read.json.numbersJson).toBeNull()
    expect(typeof read.json.createdAt).toBe('string')
    expect(read.json.clientKey).toBe(KEY_A)
    expect(read.json.legacy).toBe(false)

    const patched = await call(
      app,
      `/api/records/${id}`,
      { method: 'PATCH', body: { userNote: '旧路径备注' } },
      created.cookie,
    )
    expect(patched.status).toBe(200)
    expect(patched.json.userNote).toBe('旧路径备注')

    const deleted = await call(
      app,
      `/api/records/${id}`,
      { method: 'DELETE' },
      created.cookie,
    )
    expect(deleted.status).toBe(204)
    expect(deleted.text).toBe('')

    const again = await call(
      app,
      `/api/records/${id}`,
      { method: 'DELETE' },
      created.cookie,
    )
    expect(again.status).toBe(404)
    expect(again.json).toEqual({ error: 'RecordNotFound' })
  })

  it('still resolves a uuid row id (documented deviation from the K1-only rule)', async () => {
    const created = await createRecord(app, undefined)
    expect(created.json.id).toMatch(UUID_RE)
    const read = await call(
      app,
      `/api/records/${created.json.id}`,
      undefined,
      created.cookie,
    )
    expect(read.status).toBe(200)
  })

  it('hides another user row behind RecordNotFound', async () => {
    const owner = await createRecord(app, undefined, { clientKey: KEY_A })
    const other = await createRecord(app, undefined, { clientKey: KEY_B })
    const read = await call(
      app,
      `/api/records/${owner.json.id}`,
      undefined,
      other.cookie,
    )
    expect(read.status).toBe(404)
    expect(read.json).toEqual({ error: 'RecordNotFound' })
  })
})

describe('records: write switch', () => {
  const app = makeApp()

  beforeEach(async () => {
    await applyD1Migrations()
    await runD1Query('DELETE FROM records')
    await runD1Query('DELETE FROM sessions')
    await runD1Query('DELETE FROM users')
  })

  it('stops every write but not reads when RECORDS_WRITE_ENABLED=0', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    const id = created.json.id as string
    const off: TestEnv = { ...(env as TestEnv), RECORDS_WRITE_ENABLED: '0' }

    const post = await createRecord(app, created.cookie, {}, off)
    expect(post.status).toBe(503)
    expect(post.json).toEqual({ error: 'records_write_disabled' })

    const patchKey = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'PATCH', body: { userNote: 'x' } },
      created.cookie,
      off,
    )
    expect(patchKey.status).toBe(503)

    const patchId = await call(
      app,
      `/api/records/${id}`,
      { method: 'PATCH', body: { userNote: 'x' } },
      created.cookie,
      off,
    )
    expect(patchId.status).toBe(503)

    const deleteKey = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      { method: 'DELETE' },
      created.cookie,
      off,
    )
    expect(deleteKey.status).toBe(503)

    const deleteId = await call(
      app,
      `/api/records/${id}`,
      { method: 'DELETE' },
      created.cookie,
      off,
    )
    expect(deleteId.status).toBe(503)

    expect(await countRecords()).toBe(1)
    expect(await clientKeyOf(id)).toBe(KEY_A)

    const list = await call(app, '/api/records', undefined, created.cookie, off)
    expect(list.status).toBe(200)
    expect(list.json.records).toHaveLength(1)
    const readKey = await call(
      app,
      `/api/records/by-client-key/${KEY_A}`,
      undefined,
      created.cookie,
      off,
    )
    expect(readKey.status).toBe(200)
    const readId = await call(
      app,
      `/api/records/${id}`,
      undefined,
      created.cookie,
      off,
    )
    expect(readId.status).toBe(200)
  })

  it('treats 1 / unset / false-ish values as documented', async () => {
    const created = await createRecord(app, undefined, { clientKey: KEY_A })
    for (const value of ['1', '', 'yes', 'TRUE']) {
      const res = await createRecord(
        app,
        created.cookie,
        { clientKey: KEY_A },
        { ...(env as TestEnv), RECORDS_WRITE_ENABLED: value },
      )
      expect(res.status).toBe(200)
    }
    for (const value of ['0', 'false', 'OFF']) {
      const res = await createRecord(
        app,
        created.cookie,
        {},
        { ...(env as TestEnv), RECORDS_WRITE_ENABLED: value },
      )
      expect(res.status).toBe(503)
    }
  })
})
