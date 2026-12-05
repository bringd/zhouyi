# P0 执行清单（2026-12-01）

> 配套：[前端改造方案](./2026-12-01-frontend-revamp-plan.md) · [发布运行手册](./release-runbook.md)
>
> 这份文件不是方案，是**工单**：每条都有「改哪个文件、跑什么命令、怎么算过、怎么退」。
> 三条 P0 按依赖排序执行；每条都是**独立可发布**的，不要求三条一起上。

## 执行顺序与阻塞关系

```
P0-1 发布撤回（feed 软删 + 确认层）──┐
                                    ├──▶ 都要先过 §0.5 发布手册的冒烟
P0-2 撤朱砂（前端，无后端依赖）──────┘

P0-3 记录身份 clientKey ── 需要 P0-1 的迁移机制先跑通（同一套 wrangler 流程）
```

- **P0-2 可以与其它两条并行**：纯前端，不碰 D1、不碰 Worker。
- **P0-1 必须先做**（它给 P0-3 打通迁移与发布流程）。
- **P0-3 最后做**（DDL 改动最多，且要回填）。

---

## P0-1 发布撤回（方案 §1.1）

### 现状（已核实）

- `worker/src/routes/feed.ts`：`GET /`（38 行）、`POST /`（72 行）、`GET /:id`（110 行）、`POST /:id/replies`（153 行）——**没有 DELETE**。
- `worker/src/db/schema.ts` 的 `sharedPosts` 已有 `userId`（`user_id`，notNull），可直接做作者校验。
- `src/lib/feed.ts`：`publishPost`（105 行）直接把前端对象丢给 `POST /api/feed`，**没有字段白名单**。
- 前端**还没有** `PublishConfirm.tsx`，也没有 `src/data/publish-schema.json`。
- 迁移目录是 `worker/src/db/migrations/`（`worker/wrangler.toml` 里 `migrations_dir = "src/db/migrations"`），现有 `0001_initial.sql`、`0002_sms_auth_fields.sql`。

### 步骤

| # | 动作 | 文件 | 判据 |
|---|---|---|---|
| 1 | 加软删列 | 新建 `worker/src/db/migrations/0003_feed_soft_delete.sql`：`ALTER TABLE shared_posts ADD COLUMN deleted_at TEXT NULL;` | 本地 `wrangler d1 migrations apply zhouyi-db --local` 成功，`PRAGMA table_info(shared_posts)` 出现 `deleted_at` |
| 2 | Schema 同步 | `worker/src/db/schema.ts`：`deletedAt: text('deleted_at')` | `cd worker && npm run build`（tsc）0 错误 |
| 3 | 列表/详情过滤 | `feed.ts`：`GET /`、`GET /:id`、`POST /:id/replies` 的 where 都加 `isNull(sharedPosts.deletedAt)` | 已删帖子在列表与详情都 404 |
| 4 | 发帖写作者 | `feed.ts` `POST /`：忽略 body 里的 `userId`/`authorId`，只用 `c.get("userId")` | 带 `userId` 的请求 → `400 unknown_field`，D1 无新行 |
| 5 | 撤回端点 | `feed.ts` 新增 `DELETE /:id`：会话 userId 与行 `user_id` 比对；不等 → 403 `not_author`；无会话 → 401；命中 → 写 `deleted_at` 返回 204；已删再删 → 204 | 作者 204、他人 403、匿名旧帖（`user_id IS NULL`）403、重复 204 |
| 6 | 载荷白名单 | 新建 `src/data/publish-schema.json`（7 字段：`mainHexagramId`/`changedHexagramId`/`movingLine`/`question`/`summary`/`note`/`nickname`，逐字段 `type/required/max`），`scripts/sync-publish-schema.mjs` 复制到 `worker/src/data/publish-schema.json` | 前后端读同一份 JSON；`tests/lib/publishSchema.test.ts` 断言逐字节相等 |
| 7 | 请求侧过滤 | `src/lib/feed.ts` 的 `publishPost`：先过 `normalizePublishPayload`（按 schema 裁剪），再发请求 | 单测：未勾问题/备注时请求体不含该键 |
| 8 | 确认层 | 新建 `src/components/sections/PublishConfirm.tsx`（两套皮肤共用，令牌 + 白名单文案）；`ResultDisplay` 的发布按钮改为先开确认 | 取消 → DevTools 无 POST；确认 → 只带勾选字段 |
| 9 | 写开关 | Worker secret `FEED_WRITE_ENABLED`（`1` 开 / `0` → `POST`/`DELETE` 返回 503 `feed_write_disabled`，`GET` 不受影响） | 开关关闭时 `POST` 503、`GET /api/feed` 仍 200 |

### 验证

```bash
cd worker && npm test                      # 新增 feed 撤回与白名单用例
npx vitest run tests/lib/feed.test.ts tests/components/PublishConfirm.test.tsx
npm run typecheck
```

### 回退

- 代码回退：`FEED_WRITE_ENABLED=0` 先关闭写入口（连撤回一起关），再把 Worker 版本切回上一个 version-id。
- 数据：`0003` 只加列，不删数据；回退代码后 `deleted_at` 变成无用列，**不要** `DROP COLUMN`（方案 §0.5 已禁止）。

---

## P0-2 撤朱砂（方案 §1.7）

### 现状（已核实）

| 位置 | 内容 |
|---|---|
| `src/lib/appearance.ts` | `APPEARANCE_IDS`（11 行）含 `'zhusha'`；`APPEARANCES` 里朱砂条目（40 行）；`APPEARANCE_PAGE_BG`（73 行）有 `zhusha: '#f3ecdd'` |
| `src/components/appearances/registry.ts` | 5–7 行 import 三个 Zhusha 组件；29 / 38 / 47 行注册 |
| `src/components/appearances/zhusha/` | `HomeZhusha.tsx` 8.2KB、`CastZhusha.tsx` 8KB、`ResultZhusha.tsx` 13.2KB、`parts.tsx` 2.1KB |
| `src/styles/appearance.css` | 3 处 zhusha 选择器 |
| 测试 | `tests/lib/appearance.test.ts`（7 处）、`tests/components/AppearanceSwitcher.test.tsx`（7 处）、`tests/components/AppearanceSwitchState.test.tsx`（1 处） |

### 步骤

1. **存储值迁移（先做，单独 PR 可发）**：`getAppearance()` 读到 `'zhusha'` 时返回 `'yehang'` 并回写；保留白名单里的 `'zhusha'` **只用于读取**。
   判据：单测覆盖「localStorage 存 zhusha → 返回 yehang 且已回写」。
2. **摘注册**：删 `registry.ts` 的 3 个 import 与 3 行注册；`appearance.ts` 从 `APPEARANCE_IDS` / `APPEARANCES` / `APPEARANCE_PAGE_BG` 移除 `zhusha`。
   判据：`npx tsc -b` 0 错误；外观切换只剩两套。
3. **删视图**：删除 `src/components/appearances/zhusha/` 整目录、`src/styles/appearance.css` 里 3 处选择器。
   判据：`grep -r "zhusha" src/` 只剩步骤 1 的迁移代码与注释。
4. **改测试**：3 个测试文件按两套重写；删除只针对朱砂的用例。
   判据：`npx vitest run tests/lib/appearance.test.ts tests/components/` 全绿。
5. **产物门禁**：`scripts/check-bundles.mjs` 断言任一 chunk 的 `moduleIds`/`cssModules` 都不含 `appearances/zhusha/`。
   判据：故意把 zhusha 加回 registry → 脚本必须失败。

### 验证

```bash
npm run build                       # 含 postbuild copy-functions
node scripts/check-bundles.mjs      # 0 命中
npx vitest run tests
npm run typecheck
```

### 回退

- 纯前端：把部署切回上一个 Pages 部署（`wrangler pages deployment list` 取 target）。
- 用户影响：存过朱砂的用户回退后仍能正常打开（回退版本认识 zhusha），**不会白屏**——这正是步骤 1 必须先做的原因。

---

## P0-3 记录身份 `clientKey`（方案 §1.2）

### 现状（已核实）

- `worker/src/routes/records.ts`：`POST /`（38）、`GET /`（74）、`GET /:id`（91）、`PATCH /:id`（103）、`DELETE /:id`（124）。
- `records.ts:12-23` 的 `createSchema` 要求 `type`、`movingLine`、`changedHexagramId` **必填**，`question ≤ 500`。
- `worker/src/db/schema.ts` 的 `records`：`id` 是 `text` 主键（不是数字），已有 `type/question/numbersJson/region/timezone/mainHexagramId/movingLine/changedHexagramId/aiInterpretation`。

### 步骤

1. **迁移**：`worker/src/db/migrations/0004_add_client_key.sql`
   ```sql
   ALTER TABLE records ADD COLUMN client_key TEXT NULL;
   CREATE UNIQUE INDEX IF NOT EXISTS idx_records_client_key
     ON records(client_key) WHERE client_key IS NOT NULL;
   ```
   判据：本地 apply 成功；`PRAGMA index_list(records)` 出现 `idx_records_client_key`。
2. **生成键**：前端 `crypto.randomUUID()` 生成 `clientKey`，随 `POST /api/records` 一起发；Worker 侧校验 UUID 正则，重复 → 200 返回既有行（幂等）。
3. **端点分流**：**旧路径 `/api/records/:id` 只接受 K1（`^[1-9]\d*$`），其余一律 404**；新路径统一 `/api/records/by-client-key/:clientKey`。
4. **回填**：`scripts/backfill-client-keys.mjs` 对 `client_key IS NULL` 的行用 UUID v5（命名空间 + 原 `id`）生成，`--file` 输出 SQL 供 `wrangler d1 execute --remote --file`。
5. **核验**：`SELECT count(*) FROM records WHERE client_key IS NULL;` 必须为 0；重复执行回填不新增行。

### 验证

```bash
cd worker && npx wrangler d1 execute zhouyi-db --local --command "PRAGMA table_info(records)"
cd worker && npm test
npm run typecheck
```

### 回退

- 代码回退到不写 `client_key` 的版本；列与索引保留（方案 §0.5 禁止 `DROP COLUMN`），已回填的键不影响旧代码。

---

## 每次发布都要做的三件事（别省）

1. **抢发布锁**：`refs/heads/release-lock` 追加 `lock:` 提交（手册 §2）。
2. **部署后 10 分钟采样**：`node scripts/check-release-health.mjs`，成功率 < 95%（40 次采样 < 38 次）立即停。
3. **回看 24h**：Worker 5xx 比例、旧 build 的 `unknown_field` 计数、`deleted_at` 是否只在预期行上。
