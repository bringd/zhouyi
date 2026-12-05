# 发布运行手册（release-runbook）

> 配套方案：`docs/plans/2026-12-01-frontend-revamp-plan.md`（§0.4–§0.10）。
> 本文件是**门禁凭据**：没有填写并附输出的行，视为未通过。
> 环境：Windows / pwsh；本地 miniflare D1；生产 Cloudflare Pages + Worker + D1（`zhouyi-db`）。

## 发布锁（任何发布开始前填写，结束清空）

| 持有者 | 对象（D1/Worker/Pages） | 开始时间 | 结束时间 |
|---|---|---|---|
| _（空 = 无人持有）_ | | | |

---

## 1. 本地预演（G0 判据；2026-12-01 已执行）

执行环境：`D:\eight\worker`，wrangler `3.114.17`，本地 D1（miniflare），Node 直连（清空 `HTTP(S)_PROXY`、`NO_PROXY='*'`）。

| # | 场景 | 命令 | 实际输出（关键片段） | 通过 | 日期 |
|---|---|---|---|---|---|
| L1 | 本地迁移幂等（对现有迁移集重跑） | `cd worker && npx wrangler d1 migrations apply zhouyi-db --local` | `✅ No migrations to apply!` | Y | 2026-12-01 |
| L2 | 旧 Worker 健康检查 | `GET http://127.0.0.1:8787/health` | `200`，54 字节 | Y | 2026-12-01 |
| L3 | 旧 Worker 读社区列表 | `GET /api/feed` | `200`，380 字节（空列表结构） | Y | 2026-12-01 |
| L4 | 旧 Worker 读记录列表 | `GET /api/records` | `200`，36 字节（空列表） | Y | 2026-12-01 |
| L5 | 旧 Worker 会话解析 | `GET /api/auth/me` | `200 {"userId":"10150f2b-0cb4-418f-bf97-499473840c69","mode":"guest"}` | Y | 2026-12-01 |
| L6 | 旧 Worker 写校验现状（作为契约基线） | `POST /api/records` body `{"mainHexagramId":46,"summary":"drill-probe","question":"drill question"}` | `400 {"error":"ValidationError","details":{"formErrors":[],"fieldErrors":{"type":["Required"],"movingLine":["Required"],"changedHexagramId":["Required"]}}}` | Y（记录现状） | 2026-12-01 |

**L6 的结论（必须带回方案）**：现网 `createSchema`（`worker/src/routes/records.ts:12-23`）要求 `type`、`movingLine`、`changedHexagramId` 必填，`question` 上限 500，另有 `numbers/region/timezone/userNote`；方案 §1.2a 的写入契约必须以此为基线，不得假设 `movingLine` 可为 null。

> L1–L6 只证明「当前基线可执行」；依赖新功能的断言（写开关 503、`clientKey` 幂等、撤回 404）属于候选构建门禁 G1-*，在对应任务实现后执行。

---

## 2. 四阶段生产表（每次发布前复制一行填写）

| 阶段 | 停止条件 | 回退命令 | 数据必须保留 | 冒烟断言（按端点契约） | 实测（部署 ID / 状态码 / 时间） |
|---|---|---|---|---|---|
| 迁移后（Worker 未发） | 旧 Worker 读新表报错 | 只补执行缺失语句，不撤列不清数据 | 新列全空也合法 | 旧 Worker 全端点按契约返回；`/api/feed` 条数不变；`records.client_key` 列存在 | _待填_ |
| Worker 发布后（Pages 未发） | 5xx > 1% 且绝对 ≥ 5 | 只能退到 `candidateRollbacks` 内 | `records.client_key` 新写入数据 | 旧客户端夹具 `POST /api/feed` → 201；`POST /api/records`（无 clientKey）→ 201 且 `record.clientKey` 为 uuid | _待填_ |
| Pages 发布后 | 白屏判据命中 / 4xx·5xx 超阈值 | Pages 回滚到登记部署 ID | localStorage 不清、D1 不回滚 | 冒烟清单全绿；`X-AI-Model` 等于本次 `AI_MODEL` | _待填_ |
| 开关开启后 | 发布成功率 < 95% 或出现 `unknown_field` | 按值班表关闭对应开关 | 已发布内容不删 | 合法 POST 201；带未知字段 400 `unknown_field`；列表 200 | _待填_ |
| 开关关闭后 | — | — | D1 行数不变 | 对应端点 503 + 约定错误码；`count(*)` 不变；读取 200 | _待填_ |

**白屏判据**：`main` 不存在 / `main.textContent` 为空 / `main` 高度 < 100px；每 URL 采样 5 次（间隔 2s），≥3 次命中即判白屏。
**4xx/5xx 阈值**：发布后 30 分钟窗口，基线取发布前 7 天同时段中位数；4xx 率 > 2× 基线且绝对 ≥10，或 5xx 率 >1% 且绝对 ≥5 → 停止发布。

---

## 3. 候选构建门禁（G1-*，实现后执行）

| 门禁 | 候选构建版本/提交 | 命令 | 输出摘要 | 通过 | 日期 |
|---|---|---|---|---|---|
| G1-feed | _待填_ | _待填_ | _待填_ | _待填_ | _待填_ |
| G1-records | _待填_ | _待填_ | _待填_ | _待填_ | _待填_ |
| G1-ai | _待填_ | _待填_ | _待填_ | _待填_ | _待填_ |
| G1-proxy | _待填_ | _待填_ | _待填_ | _待填_ | _待填_ |

**候选构建回退演练（首次生产变更前必须全部有记录；缺一行即阻断发布）**

| # | 演练 | 目标构建 / 部署 ID | 命令 | 退出码 | 实际状态码与数据比对 | 通过 | 日期 |
|---|---|---|---|---|---|---|---|
| D1 | 兼容 Worker 回退（B → A） | _待填_ | `wrangler rollback <A-id>` | _待填_ | 回退后 `POST /api/records` 201、`GET /api/records` 200、记录的 `client_key` 未丢 | _待填_ | _待填_ |
| D2 | 无合格回退目标时逐端点停写 | _待填_ | `wrangler secret put FEED_WRITE_ENABLED=0` / `RECORDS_WRITE_ENABLED=0` | _待填_ | `POST /api/feed`、`DELETE /api/feed/:id`、`POST/PATCH/DELETE /api/records` 全 503；目标行 `deleted_at/updated_at/user_note` 前后逐字段相等；列表/详情仍 200 | _待填_ | _待填_ |
| D3 | 半迁移恢复（只跑 ALTER，不跑索引） | _待填_ | `wrangler d1 execute ... --command "ALTER TABLE ..."` 后补跑索引 | _待填_ | 半迁移期间旧 Worker 读写 200；补齐索引后仍 200；`PRAGMA index_list(records)` 含 `idx_records_user_client_key` | _待填_ | _待填_ |
| D4 | 回退后撤回帖仍不可见 | _待填_ | 撤回一条 → 回退 Worker → 再查 | _待填_ | 列表不含该帖、`GET /api/feed/:id` 404 | _待填_ | _待填_ |

---

## 4. Worker 回退目标登记（每次发布前填一行）

| 发布前 Worker 版本 | `pagesDependsOn` | `compatibleSchema` | `candidateRollbacks` | `minRollbackId` | 无合格目标时的动作 |
|---|---|---|---|---|---|
| _待填_ | _待填_ | _待填_ | _待填_ | _待填_ | 按值班表关闭对应写开关（只停写不停读） |

---

## 5. 回退命令速查

| 对象 | 查询 | 回退 |
|---|---|---|
| Pages | `npx wrangler pages deployment list --project-name=orix-studio` | Dashboard → Pages → orix-studio → Deployments → 目标 → `Rollback to this deployment`（CLI 无回滚子命令） |
| Worker | `cd worker && npx wrangler deployments list` | `cd worker && npx wrangler rollback <deployment-id>` |
| D1 | `npx wrangler d1 migrations list zhouyi-db --remote` | 不回退结构；只补执行缺失语句 |
| 写开关 | — | `npx wrangler secret put <FLAG>` → `npx wrangler deploy` |

回退后按端点契约核对：`GET /`、`/codex`、`/hexagram/1` → 200 且非白屏；`GET /api/feed`、`/api/records` → 200 且条数不变；`POST` 开时 201 / 关时 503 且 `count(*)` 不变；撤回 id → 404。
