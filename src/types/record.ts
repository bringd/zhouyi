import type { HexagramId } from './hexagram'
import type { AppearanceId } from '@/lib/appearance'

/**
 * User records — divination history and saved items.
 * Stored in LocalStorage (no backend in MVP).
 */

/** 三数起卦或今日卦境的记录 */
export interface UserRecord {
  /** uuid */
  id: string

  /** 记录类型 */
  type: 'three-number' | 'daily'

  /** 创建时间戳 (ms) */
  createdAt: number

  /** 三数起卦时的问题 (可选) */
  question?: string

  /** 三数起卦的输入 */
  numbers?: [number, number, number]

  /** 时区 (IANA, e.g. 'Asia/Singapore') */
  region: string

  /** 时区 (e.g. "Asia/Singapore") */
  timezone: string

  /** 本卦 ID */
  mainHexagramId: HexagramId

  /** 动爻 (1-6) */
  movingLine: 1 | 2 | 3 | 4 | 5 | 6

  /** 变卦 ID */
  changedHexagramId: HexagramId

  /** AI 解读 (用户主动请求时缓存) */
  aiInterpretation?: string

  /** 用户备注 */
  userNote?: string

  /**
   * 云端幂等键（RFC 4122 UUID）。
   *
   * 首次「收藏到云端卦册」时由 `src/lib/clientKey.ts` 生成并随
   * `POST /api/records` 一起发送；写成功后回写到本地记录，重试 / 断网
   * 重发时复用同一个键，服务端按 `(user_id, client_key)` 去重。
   * 旧记录没有该字段，属正常——它们走服务端补键的兼容路径。
   */
  clientKey?: string

  /** schema 版本 */
  version: 1
}

/** 用户设置 */
export interface UserSettings {
  /** Claude API Key (加密存 LocalStorage) */
  apiKey?: string

  /** 首选语言 (MVP 仅 zh-CN) */
  preferredLocale: 'zh-CN'

  /** 主题 (MVP 仅 light) */
  theme: 'light'

  /**
   * 站点外观：三套视觉风格之一。
   * 与 theme 分开存放——theme 仍是「明/暗」的老字段，扩展它会混装两种语义。
   */
  appearance?: AppearanceId
}
