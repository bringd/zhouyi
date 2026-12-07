/**
 * 记录幂等键（clientKey）。
 *
 * 「收藏到云端卦册」在网络抖动时可能重发；没有幂等键，重发就会在云端
 * 留下重复记录。clientKey 由浏览器在**首次**保存时生成（RFC 4122 UUID），
 * 随 `POST /api/records` 一起发送，Worker 按 `(user_id, client_key)` 去重：
 * 同键重发返回既有行（200），不会新增一条。
 *
 * 键一旦写入就不可更改——改键等于换了一条记录。
 *
 * 校验正则必须与 `worker/src/routes/records.ts` 的 `CLIENT_KEY_RE` 保持
 * 一致；`tests/lib/clientKey.test.ts` 会比对两处源码，防止漂移。
 */

/** RFC 4122 UUID（版本 1–5，variant 8/9/a/b），只认小写十六进制。 */
export const CLIENT_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** 是不是一个可用的 clientKey。 */
export function isClientKey(value: unknown): value is string {
  return typeof value === 'string' && CLIENT_KEY_RE.test(value)
}

const HEX = '0123456789abcdef'

function hex(byte: number): string {
  return HEX[(byte >> 4) & 0xf] + HEX[byte & 0xf]
}

/** 把 16 个字节排成 v4 形状：第 7 字节高 4 位固定 4，第 9 字节高 2 位固定 10。 */
function formatV4(bytes: Uint8Array): string {
  const b = Array.from(bytes.slice(0, 16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  return [
    b.slice(0, 4).map(hex).join(''),
    b.slice(4, 6).map(hex).join(''),
    b.slice(6, 8).map(hex).join(''),
    b.slice(8, 10).map(hex).join(''),
    b.slice(10, 16).map(hex).join(''),
  ].join('-')
}

/**
 * 生成一个新的 clientKey。**永不抛错**，按顺序退：
 *   1. `crypto.randomUUID()`（安全上下文 / 现代浏览器）
 *   2. `crypto.getRandomValues()` 手工拼 v4
 *   3. `Math.random()` 兜底
 *
 * 三条路都拿不到合法键时返回 `''`——调用方应当把它当作「没有键」，
 * 不发 `clientKey` 字段，让服务端补一个（等价于旧客户端行为：仍然安全，
 * 只是失去幂等）。
 */
export function createClientKey(): string {
  try {
    const c: Crypto | undefined = globalThis.crypto
    if (c && typeof c.randomUUID === 'function') {
      const key = c.randomUUID()
      if (isClientKey(key)) return key
    }
    if (c && typeof c.getRandomValues === 'function') {
      const bytes = new Uint8Array(16)
      c.getRandomValues(bytes)
      const key = formatV4(bytes)
      if (isClientKey(key)) return key
    }
  } catch {
    // 隐私模式等场景下 crypto 可能抛错，落到 Math.random 兜底。
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const bytes = new Uint8Array(16)
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
    const key = formatV4(bytes)
    if (isClientKey(key)) return key
  }
  return ''
}
