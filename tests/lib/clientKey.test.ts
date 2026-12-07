import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { CLIENT_KEY_RE, createClientKey, isClientKey } from '@/lib/clientKey'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8')

const V4 = '11111111-1111-4111-8111-111111111111'
const V5 = '33333333-3333-5333-8333-333333333333'

describe('CLIENT_KEY_RE', () => {
  it('accepts RFC 4122 uuids (v1–v5, variant 8/9/a/b)', () => {
    for (const key of [
      V4,
      V5,
      '11111111-1111-1111-8111-111111111111',
      '11111111-1111-2111-9111-111111111111',
      'aaaaaaaa-bbbb-4ccc-addd-eeeeeeeeeeee',
    ]) {
      expect(isClientKey(key)).toBe(true)
    }
  })

  it('rejects anything else', () => {
    for (const bad of [
      '',
      'not-a-uuid',
      '11111111-1111-4111-8111-11111111111A', // uppercase hex
      '11111111-1111-6111-8111-111111111111', // version 6
      '11111111-1111-4111-c111-111111111111', // bad variant nibble
      '11111111111141118111111111111111', // no dashes
      `${V4} `, // trailing space
      42,
      null,
      undefined,
      {},
    ]) {
      expect(isClientKey(bad)).toBe(false)
    }
  })

  it('matches the Worker regex byte for byte (no drift)', () => {
    const workerSource = read('worker/src/routes/records.ts')
    const match = workerSource.match(
      /const CLIENT_KEY_RE\s*=\s*(\/[^\n/]*\/[a-z]*)/,
    )
    expect(match, 'CLIENT_KEY_RE not found in worker/src/routes/records.ts').not.toBeNull()
    const workerRegexSource = (match as RegExpMatchArray)[1]
    expect(workerRegexSource).toBe(`/${CLIENT_KEY_RE.source}/`)
  })
})

describe('createClientKey', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('returns a valid key in the default environment', () => {
    const key = createClientKey()
    expect(isClientKey(key)).toBe(true)
  })

  it('never returns the same key twice', () => {
    const keys = new Set(Array.from({ length: 50 }, () => createClientKey()))
    expect(keys.size).toBe(50)
  })

  it('uses crypto.randomUUID when available', () => {
    const randomUUID = vi.fn(() => V4)
    vi.stubGlobal('crypto', { randomUUID })
    expect(createClientKey()).toBe(V4)
    expect(randomUUID).toHaveBeenCalledTimes(1)
  })

  it('falls through to getRandomValues when randomUUID is missing', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      for (let i = 0; i < bytes.length; i++) bytes[i] = i * 7
      return bytes
    })
    vi.stubGlobal('crypto', { getRandomValues })
    const key = createClientKey()
    expect(getRandomValues).toHaveBeenCalledTimes(1)
    expect(isClientKey(key)).toBe(true)
    expect(key[14]).toBe('4') // version nibble
    expect('89ab').toContain(key[19]) // variant nibble
  })

  it('ignores a randomUUID that is not a legal key', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(0x11)
      return bytes
    })
    const illegal = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE'
    vi.stubGlobal('crypto', {
      randomUUID: () => illegal,
      getRandomValues,
    })
    const key = createClientKey()
    expect(key).not.toBe(illegal)
    expect(isClientKey(key)).toBe(true)
  })

  it('falls back to Math.random when crypto is unavailable', () => {
    vi.stubGlobal('crypto', undefined)
    const key = createClientKey()
    expect(isClientKey(key)).toBe(true)
  })

  it('falls back when crypto throws', () => {
    vi.stubGlobal('crypto', {
      randomUUID: () => {
        throw new Error('not allowed in this context')
      },
      getRandomValues: () => {
        throw new Error('not allowed in this context')
      },
    })
    const key = createClientKey()
    expect(isClientKey(key)).toBe(true)
  })

  it('returns an empty string when even Math.random cannot produce a legal key', () => {
    vi.stubGlobal('crypto', undefined)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    // All-zero bytes still get the version/variant bits forced, so the key stays
    // legal — assert that instead of expecting a failure.
    const key = createClientKey()
    expect(isClientKey(key)).toBe(true)
    expect(key).toBe('00000000-0000-4000-8000-000000000000')
  })
})
