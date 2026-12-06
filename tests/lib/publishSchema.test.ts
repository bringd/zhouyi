import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import {
  PUBLISH_SCHEMA,
  normalizePublishPayload,
  type PublishSchema,
} from '@/lib/publishPayload'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8')

const VALID = {
  mainHexagramId: 1,
  changedHexagramId: 2,
  movingLine: 3,
}

describe('publish-schema.json is the single source of truth', () => {
  it('has exactly the 7 whitelisted fields', () => {
    expect(PUBLISH_SCHEMA.version).toBe(1)
    expect(PUBLISH_SCHEMA.fields.map((f) => f.name)).toEqual([
      'mainHexagramId',
      'changedHexagramId',
      'movingLine',
      'question',
      'summary',
      'note',
      'nickname',
    ])
  })

  it('keeps aiSummary as a legacy alias of summary only', () => {
    const summary = PUBLISH_SCHEMA.fields.find((f) => f.name === 'summary')
    expect(summary?.legacyAlias).toBe('aiSummary')
    const aliased = PUBLISH_SCHEMA.fields.filter((f) => f.legacyAlias)
    expect(aliased).toHaveLength(1)
  })

  it('is mirrored byte-for-byte into the Worker', () => {
    expect(read('worker/src/data/publish-schema.json')).toBe(
      read('src/data/publish-schema.json'),
    )
  })

  it('passes the sync script --check guard', () => {
    const out = execFileSync(
      process.execPath,
      [resolve(repoRoot, 'scripts/sync-publish-schema.mjs'), '--check'],
      { encoding: 'utf8' },
    )
    expect(out).toContain('in sync')
  })

  it('keeps the duplicated normaliser logic identical on both sides', () => {
    const fnBlock = read('src/lib/publishPayload.ts').match(
      /export function normalizePublishPayload[\s\S]*?\n}\n/,
    )?.[0]
    expect(fnBlock).toBeTruthy()
    expect(read('worker/src/lib/publishPayload.ts')).toContain(fnBlock as string)
  })
})

describe('normalizePublishPayload', () => {
  const schema: PublishSchema = PUBLISH_SCHEMA

  it('accepts a minimal valid payload', () => {
    const result = normalizePublishPayload(VALID, schema)
    expect(result).toEqual({ ok: true, payload: { ...VALID } })
  })

  it('rejects any key outside the whitelist and names it', () => {
    const result = normalizePublishPayload({ ...VALID, privateNote: 'x' }, schema)
    expect(result).toEqual({
      ok: false,
      error: 'unknown_field',
      field: 'privateNote',
    })
  })

  it('rejects spoofed identity keys', () => {
    for (const key of ['userId', 'authorId', 'id', 'createdAt']) {
      const result = normalizePublishPayload({ ...VALID, [key]: 'x' }, schema)
      expect(result).toEqual({ ok: false, error: 'unknown_field', field: key })
    }
  })

  it('reports a missing required field', () => {
    const result = normalizePublishPayload(
      { mainHexagramId: 1, movingLine: 3 },
      schema,
    )
    expect(result).toEqual({
      ok: false,
      error: 'field_missing:changedHexagramId',
      field: 'changedHexagramId',
    })
  })

  it('maps the legacy aiSummary alias onto summary', () => {
    const result = normalizePublishPayload(
      { ...VALID, aiSummary: '  旧摘要  ' },
      schema,
    )
    expect(result).toEqual({ ok: true, payload: { ...VALID, summary: '旧摘要' } })
  })

  it('rejects a payload that carries both summary and its alias', () => {
    const result = normalizePublishPayload(
      { ...VALID, summary: 'a', aiSummary: 'b' },
      schema,
    )
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({ error: 'field_invalid:summary' })
  })

  it('validates integer ranges', () => {
    expect(normalizePublishPayload({ ...VALID, movingLine: 7 }, schema)).toMatchObject({
      error: 'field_invalid:movingLine',
    })
    expect(
      normalizePublishPayload({ ...VALID, mainHexagramId: 1.5 }, schema),
    ).toMatchObject({ error: 'field_invalid:mainHexagramId' })
    expect(
      normalizePublishPayload({ ...VALID, changedHexagramId: '2' }, schema),
    ).toMatchObject({ error: 'field_invalid:changedHexagramId' })
  })

  it('trims strings and enforces max length', () => {
    const ok = normalizePublishPayload({ ...VALID, question: ' 问  ' }, schema)
    expect(ok).toEqual({ ok: true, payload: { ...VALID, question: '问' } })
    const tooLong = normalizePublishPayload(
      { ...VALID, question: '问'.repeat(501) },
      schema,
    )
    expect(tooLong).toMatchObject({ error: 'field_invalid:question' })
  })

  it('normalises a blank optional field to null and keeps omitted keys absent', () => {
    const result = normalizePublishPayload({ ...VALID, note: '   ' }, schema)
    expect(result).toEqual({ ok: true, payload: { ...VALID, note: null } })
    const omitted = normalizePublishPayload(VALID, schema)
    expect(omitted.ok && Object.keys(omitted.payload)).toEqual([
      'mainHexagramId',
      'changedHexagramId',
      'movingLine',
    ])
  })

  it('rejects a null required field and a non-object body', () => {
    expect(normalizePublishPayload({ ...VALID, movingLine: null }, schema)).toMatchObject({
      error: 'field_invalid:movingLine',
    })
    expect(normalizePublishPayload(null, schema)).toMatchObject({
      error: 'field_invalid:body',
    })
    expect(normalizePublishPayload([], schema)).toMatchObject({
      error: 'field_invalid:body',
    })
    expect(normalizePublishPayload('nope', schema)).toMatchObject({
      error: 'field_invalid:body',
    })
  })
})
