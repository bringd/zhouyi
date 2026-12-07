import { describe, expect, it } from 'vitest'
import { applyD1Migrations, runD1Query } from './helpers/d1'

describe('migration 0002: sessions sms auth fields', () => {
  it('adds 5 new columns with correct types/defaults and the sms_phone index', async () => {
    await applyD1Migrations()

    const columns = await runD1Query<{ name: string; type: string; notnull: number; dflt_value: string | null }>(
      'PRAGMA table_info(sessions)'
    )
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]))

    expect(byName['sms_phone']?.type).toBe('TEXT')
    expect(byName['sms_code']?.type).toBe('TEXT')
    expect(byName['sms_expires_at']?.type).toBe('INTEGER')
    expect(byName['sms_verify_attempts']?.type).toBe('INTEGER')
    expect(byName['sms_verify_attempts']?.notnull).toBe(1)
    expect(byName['sms_verify_attempts']?.dflt_value).toBe('0')
    expect(byName['sms_locked_until']?.type).toBe('INTEGER')

    const indexes = await runD1Query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='sessions'"
    )
    const indexNames = indexes.map((i) => i.name)
    expect(indexNames).toContain('sessions_sms_phone_idx')
  })
})

describe('migration 0003: shared_posts soft delete', () => {
  it('adds a nullable deleted_at column (never dropped, so rollback stays safe)', async () => {
    await applyD1Migrations()

    const columns = await runD1Query<{ name: string; type: string; notnull: number; dflt_value: string | null }>(
      'PRAGMA table_info(shared_posts)'
    )
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]))

    expect(byName['deleted_at']?.type).toBe('TEXT')
    expect(byName['deleted_at']?.notnull).toBe(0)
    expect(byName['deleted_at']?.dflt_value).toBeNull()
  })
})

describe('migration 0004: records client_key', () => {
  it('adds a nullable client_key column and the per-user unique index', async () => {
    await applyD1Migrations()

    const columns = await runD1Query<{ name: string; type: string; notnull: number; dflt_value: string | null }>(
      'PRAGMA table_info(records)'
    )
    const byName = Object.fromEntries(columns.map((c) => [c.name, c]))

    expect(byName['client_key']?.type).toBe('TEXT')
    expect(byName['client_key']?.notnull).toBe(0)
    expect(byName['client_key']?.dflt_value).toBeNull()

    const indexes = await runD1Query<{ name: string; unique: number }>(
      'PRAGMA index_list(records)'
    )
    const target = indexes.find((i) => i.name === 'idx_records_user_client_key')
    expect(target).toBeDefined()
    expect(Number(target?.unique)).toBe(1)

    const columnsOfIndex = await runD1Query<{ name: string }>(
      "PRAGMA index_info('idx_records_user_client_key')"
    )
    expect(columnsOfIndex.map((c) => c.name)).toEqual(['user_id', 'client_key'])
  })
})
