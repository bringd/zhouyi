#!/usr/bin/env node
/**
 * Copy the publish payload whitelist to the Worker tree.
 *
 * `src/data/publish-schema.json` is the source of truth; the Worker
 * cannot import from `src/`, so this script mirrors it to
 * `worker/src/data/publish-schema.json`.
 *
 *   node scripts/sync-publish-schema.mjs           # write the copy
 *   node scripts/sync-publish-schema.mjs --check   # exit 1 when out of sync
 *
 * `tests/lib/publishSchema.test.ts` runs `--check` so a hand-edited
 * Worker copy fails the suite.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'src/data/publish-schema.json')
const target = resolve(root, 'worker/src/data/publish-schema.json')

const wanted = readFileSync(source, 'utf8')
let current = null
try {
  current = readFileSync(target, 'utf8')
} catch {
  current = null
}

if (process.argv.includes('--check')) {
  if (current !== wanted) {
    console.error(
      'publish-schema.json is out of sync — run: node scripts/sync-publish-schema.mjs',
    )
    process.exit(1)
  }
  console.log('publish-schema.json in sync')
  process.exit(0)
}

mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, wanted)
console.log(`synced ${source} -> ${target}`)
