#!/usr/bin/env node
// Backfill records.client_key for rows that predate migration 0004.
//
// Migration 0004 adds the column and a UNIQUE index on (user_id, client_key).
// Old rows keep client_key = NULL, which the API reports as `legacy: true`.
// This script mints a deterministic key per row -- UUID v5 over a fixed
// namespace plus the row's original id -- and emits idempotent UPDATEs:
//
//   UPDATE records SET client_key = '<v5>' WHERE id = '<id>' AND client_key IS NULL;
//
// Re-running it is safe: `client_key IS NULL` stops matching once a row is
// filled, and the same id always maps to the same key.
//
// Usage (run from the repo root):
//   node scripts/backfill-client-keys.mjs --dry-run
//   node scripts/backfill-client-keys.mjs --file .tmp/backfill-client-keys.sql
//   node scripts/backfill-client-keys.mjs --remote --file .tmp/backfill-client-keys.sql
//   node scripts/backfill-client-keys.mjs --ids .tmp/ids.txt --dry-run
//
// Then apply + verify:
//   cd worker && npx wrangler d1 execute zhouyi-db --remote --file ../.tmp/backfill-client-keys.sql
//   cd worker && npx wrangler d1 execute zhouyi-db --remote \
//     --command "SELECT count(*) AS missing FROM records WHERE client_key IS NULL"
//
// Flags:
//   --database <name>  D1 database (default: zhouyi-db)
//   --remote           query the remote database (default: --local)
//   --file <path>      write the SQL there (default: stdout)
//   --ids <path>       read ids from a file instead of querying D1
//   --dry-run          report what would change; write nothing
//   --namespace <uuid> override the v5 namespace (never do this in production:
//                      it changes every generated key)

import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Project-specific namespace. Changing it re-keys every row.
const DEFAULT_NAMESPACE = '0f9c2b4e-6a1d-4c3b-9e2f-5d7a8c1b3e40'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workerDir = resolve(rootDir, 'worker')

/** wrangler lives in worker/node_modules; fall back to the root install. */
function resolveWranglerBin() {
  const candidates = [
    resolve(workerDir, 'node_modules/wrangler/bin/wrangler.js'),
    resolve(rootDir, 'node_modules/wrangler/bin/wrangler.js'),
  ]
  const found = candidates.find((path) => existsSync(path))
  if (!found) {
    throw new Error(
      'wrangler not found; run `cd worker && npm install` first, or pass --ids <file>',
    )
  }
  return found
}

function parseArgs(argv) {
  const out = {
    database: 'zhouyi-db',
    remote: false,
    file: null,
    ids: null,
    dryRun: false,
    namespace: DEFAULT_NAMESPACE,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--remote') out.remote = true
    else if (arg === '--dry-run') out.dryRun = true
    else if (arg === '--database') out.database = argv[++i]
    else if (arg === '--file') out.file = argv[++i]
    else if (arg === '--ids') out.ids = argv[++i]
    else if (arg === '--namespace') out.namespace = argv[++i]
    else throw new Error(`unknown flag: ${arg}`)
  }
  return out
}

/** RFC 4122 v5: SHA-1(namespace bytes + name bytes), version/variant patched. */
export function uuidV5(name, namespace = DEFAULT_NAMESPACE) {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex')
  if (ns.length !== 16) throw new Error(`bad namespace uuid: ${namespace}`)
  const hash = createHash('sha1')
    .update(Buffer.concat([ns, Buffer.from(String(name), 'utf8')]))
    .digest()
  const bytes = Buffer.from(hash.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-')
}

/** Single-quoted SQL literal; `''` is the only escape SQLite needs. */
export function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

/**
 * One idempotent statement per row. The id is always compared as a TEXT
 * literal -- ids in this table are UUID strings, and a bare numeric
 * comparison would silently match nothing.
 */
export function buildUpdate(id, clientKey) {
  const stmt =
    `UPDATE records SET client_key = ${sqlLiteral(clientKey)} ` +
    `WHERE id = ${sqlLiteral(id)} AND client_key IS NULL;`
  if (/WHERE\s+id\s*=\s*\d/.test(stmt)) {
    throw new Error(`refusing a bare numeric id comparison: ${stmt}`)
  }
  return stmt
}

function readIdsFromFile(path) {
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

/**
 * wrangler prints a banner before the JSON payload, and the banner can
 * contain brackets of its own. Try every `[` as a candidate start and keep
 * the first slice that parses into an array.
 */
function parseWranglerJson(text) {
  const end = text.lastIndexOf(']')
  if (end === -1) throw new Error(`could not find JSON in wrangler output:\n${text}`)
  for (
    let start = text.indexOf('[');
    start !== -1 && start < end;
    start = text.indexOf('[', start + 1)
  ) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1))
      if (Array.isArray(parsed)) return parsed
    } catch {
      // try the next candidate
    }
  }
  throw new Error(`could not parse JSON in wrangler output:\n${text}`)
}

function readIdsFromWrangler({ database, remote }) {
  const command =
    'SELECT id FROM records WHERE client_key IS NULL ORDER BY id'
  // Run wrangler's JS entry with node directly: no shell, so the --command
  // argument keeps its spaces and quotes intact on every platform.
  const bin = resolveWranglerBin()
  const args = [
    bin,
    'd1',
    'execute',
    database,
    remote ? '--remote' : '--local',
    '--json',
    '--command',
    command,
  ]
  const res = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    cwd: workerDir,
  })
  if (res.error) throw res.error
  if (res.status !== 0) {
    throw new Error(
      `wrangler d1 execute failed (exit ${res.status}):\n${res.stderr || res.stdout}`,
    )
  }
  const parsed = parseWranglerJson(res.stdout)
  const rows = parsed?.[0]?.results
  if (!Array.isArray(rows)) {
    throw new Error(`unexpected wrangler shape: ${JSON.stringify(parsed).slice(0, 400)}`)
  }
  return rows.map((row) => row.id).filter((id) => typeof id === 'string' && id)
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const ids = opts.ids
    ? readIdsFromFile(opts.ids)
    : readIdsFromWrangler(opts)

  if (ids.length === 0) {
    console.log('nothing to backfill: every row already has client_key')
    return
  }

  const seen = new Map()
  const statements = []
  for (const id of ids) {
    const key = uuidV5(id, opts.namespace)
    if (seen.has(key) && seen.get(key) !== id) {
      throw new Error(
        `key collision: ${id} and ${seen.get(key)} both map to ${key}`,
      )
    }
    seen.set(key, id)
    statements.push(buildUpdate(id, key))
  }

  const source = opts.ids
    ? `ids file ${opts.ids}`
    : `d1 ${opts.database} (${opts.remote ? 'remote' : 'local'})`
  const header = [
    '-- generated by scripts/backfill-client-keys.mjs',
    `-- source: ${source}`,
    `-- rows: ${statements.length}`,
    `-- namespace: ${opts.namespace}`,
    '-- idempotent: re-running changes nothing once client_key is set',
    '',
  ].join('\n')
  const sql = `${header}${statements.join('\n')}\n`

  console.log(`${statements.length} row(s) need a client_key`)
  for (const [index, id] of ids.slice(0, 3).entries()) {
    console.log(`  sample ${index + 1}: ${id} -> ${statements[index].match(/= '([^']+)' WHERE/)[1]}`)
  }

  if (opts.dryRun) {
    console.log('--dry-run: nothing written')
    return
  }

  if (opts.file) {
    writeFileSync(opts.file, sql, 'utf8')
    console.log(`wrote ${opts.file}`)
  } else {
    process.stdout.write(sql)
  }

  console.log(
    'verify with: SELECT count(*) AS missing FROM records WHERE client_key IS NULL',
  )
}

const invokedDirectly =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('backfill-client-keys.mjs')
if (invokedDirectly) {
  try {
    main()
  } catch (err) {
    console.error(`backfill-client-keys: ${err.message}`)
    process.exit(1)
  }
}
