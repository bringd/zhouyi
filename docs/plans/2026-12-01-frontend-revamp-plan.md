# 易象阁前端改造方案 v3

> 日期：2026-12-01 ｜ 基线：`main` @ `5314c10`（生产 `195f4823`）
> 输入：`docs/reviews/2026-12-01-feature-page-inventory.md`、`docs/reviews/2026-12-01-sol-review.md`；v1 审核与 v2 评分记录是 `.tmp/` 下的临时产物，未留档（`.tmp/` 已被 `.gitignore` 忽略）
> v3 相对 v2：补齐发布载荷 Schema 与兼容矩阵、记录标识收敛为单一 `clientKey`、拆开记录详情与社区详情两次发布、撤朱砂与清 CSS 改为可判定断言、发布手册升级为「四阶段 × 失败处置 × 演练记录」。

---

## 0. 目标、边界、回滚原则

**目标**：让「查卦 → 读原文」成为默认路径；三套外观收敛到两套、两套共享一套结果页 DOM；清掉上线后的信任风险（误公开、记录找不到、AI 卡住）。

**不做**：不补账号体系（SMS 只做服务端关停）；不做 SSR、不改部署拓扑；不新增产品功能（单卦预渲染已剔除）。

**回退原则**：前端回滚 ≠ 整体回滚。D1 迁移只做**加列/加表**（不回删、不改既有列语义），Worker 新旧版本必须能同时读同一份数据，前端开关用环境变量关停而非退部署。
**回退三条硬规则**：① 任何回退动作都**保留 D1 列/索引与已写数据**，不执行 `DROP COLUMN`；② 回退目标必须来自下面的 `candidateRollbacks` 清单，**不得默认「上一部署」**；③ 没有合格目标时，**按 §0.6 值班决策表关闭对应端点的写开关**（只停写不停读），并前滚修复。

**Worker 回退目标登记表（每次发布前填一行，写入手册）**

| 记录项 | 说明 |
|---|---|
| `pagesDependsOn` | 本次 Pages 调用的 Worker 端点与行为清单（如 `POST /api/records` 支持无键写入、`GET /api/records/by-client-key/:clientKey` 存在） |
| `compatibleSchema` | 该 Worker 兼容的 D1 schema 版本（迁移编号，如 `0004`） |
| `candidateRollbacks` | 逐个列出**通过冒烟**、且同时满足「软删过滤已实现 + `pagesDependsOn` 全部支持 + `compatibleSchema` ≥ 当前」的 **Worker version-id**（与 §0.6 的生产演练同一单位；Pages 侧仍用 deployment-id，两列分开登记） |
| `minRollbackId` | `candidateRollbacks` 中**同时满足**「`pagesDependsOn` 全部支持该版本」且「`compatibleSchema` ≥ 当前 Schema」的最早一个；回退只能落到该列表内且不早于它，**不得默认选「上一部署」** |
| 无合格目标时的动作 | **按 §0.6 值班决策表执行**：社区写故障只关 `FEED_WRITE_ENABLED`；记录写故障只关 `RECORDS_WRITE_ENABLED`；两者故障都关；读取故障不关任何写开关、直接前滚修复 |

**回退后必测两条**：①已撤回帖子在列表与直访均不可见；②本次 Pages 依赖的接口全部可用（逐个打一次）。

---

## 批次 0｜前置（1–1.5 人日）
**演练记录索引（方案里只放指针，明细在手册；未执行的标 `待验证`，不计入通过）**：

| 演练 | 手册位置 | 当前状态 | 放行前必填 |
|---|---|---|---|
| L1–L6 本地基线 | `release-runbook.md` §1 | **已执行（2026-12-01）** | — |
| D1′ 候选 A 自身回退 | §3 D1′ | 待验证 | 环境/版本/命令/退出码/切回耗时 |
| D2-records 记录停写 | §3 D2-records | 待验证 | 开关前后状态码 + 数据快照 |
| D2-feed 社区停写 + 撤回可见性 | §3 D2-feed | 待验证 | 三写结果 + 撤回后 404 |
| D3 半迁移恢复 | §3 D3 | 待验证 | 失败点 + 补执行语句 + 结果 |
| D1 A↔B 回退 | §3 D1 | 待验证 | 起止 version-id + 切回耗时 |
| D4 回退后撤回帖仍不可见 | §3 D4 | 待验证 | 回退后 404 证据 |


| # | 动作 | 验收（可执行） |
|---|---|---|
| 0.1 | 视觉基线：固定 Chrome 版本、字体、测试数据；**4 视口（375/390/768/1440）× 11 路由 × 青岚 = 44 张**（皮肤已冻结为单外观，见 §1.7 现状），存 `docs/mockups/2026-12-01-baseline/`（`scripts/baseline-shots.mjs` 的默认 `--out`） | 脚本一条命令复跑；`manifest.json` 记录 Chrome 版本 + 每张 sha256 + `animationsFrozen` / `randomSeeded`；**两次连跑 hash 一致，或差异在容差内**（`node scripts/baseline-shots.mjs --compare <manifestA> <manifestB>`，默认 `--tolerance-max-delta 4` / `--tolerance-ratio 0.001`）。**现状（2026-12-06 已采，达标）**：44 张 PNG + `manifest.json`，全部 `appearance=qinglan`，采自生产 `https://orix-studio.pages.dev`，Chrome `158.0.8127.108`；实测两次连跑 40/44 hash 完全一致，其余 4 张（`hexagram-detail` × 4 视口）`maxDelta ≤ 2`、超阈值像素 0 → 判为通过。**不再要求**非青岚皮肤与朱砂截图（冻结后无入口） |
| 0.2 | AI 行为基线（**仅诊断，不作门槛**）：真实网关 3 次，记首字延迟 / 正文长度 / 六段完整率 | 写入批次记录；不阻断任何批次 |
| 0.3 | 未跟踪文件边界确认 | 开工前后 `git status --porcelain` 一致 |
| 0.4 | **发布运行手册** `docs/plans/release-runbook.md`（表格见 §0.5） | 4 个阶段各有「停止条件 + 回退命令 + 数据保留 + 冒烟断言」；**本地基线预演已在 2026-12-01 执行并填入该文件 §1（L1–L6，含命令与实际输出）**。**候选构建演练（在候选部署上）：①兼容 Worker 回退（A↔B 各一次）②无合格目标时逐端点停写 ③半迁移恢复 ④回退后撤回帖仍不可见**——逐行登记「部署 ID + 命令 + 退出码 + 实际状态码 + 数据前后比对」，填入该文件 §3；任一缺失或失败 → 该批次不得放行 | （本地 L1–L6 已完成，见 `docs/plans/release-runbook.md` §1；**D1′/D2/D3/D1/D4 的实测行各有专门表，未填满对应行则该阶段的放行判据不成立**——填法：环境/起止版本 ID/命令/退出码/实际响应/数据前后比对/切回耗时，缺一列即视为未完成）

### 0.5 运行手册必须包含的四阶段表（每阶段一行）

| 阶段 | 停止条件 | 回退命令 | 数据必须保留 | 冒烟断言 |
|---|---|---|---|---|
| 迁移后（Worker 未发） | 旧 Worker 读新表报错 | 迁移只加列/加索引，**不回退结构**；若必须回退，仅关闭写入并人工核查，禁止 `DROP COLUMN` | 新列全空也合法 | 旧 Worker 各端点符合各自契约（读 200 / 建 201 / 改 200 / 删 204）；`/api/feed` 列表条数不变；`records.client_key` 列存在 |

**「当前 bundle 发布成功率」的可复算定义（不得用"看起来正常"代替）**：

- **请求级版本归因**：构建时用 `define: { __BUILD_ID__: JSON.stringify(gitShortSha) }` 注入；前端每个 `fetch` 都带 `x-orix-build: __BUILD_ID__` 头。这样 **POST 请求也能按 bundle 归因**（`x-orix-build` 等于新 hash 才是"当前 bundle 发出的请求"），不必依赖 HTML 采样。

- 新 bundle 的标识 = 本次构建产物 `dist/assets/index-<hash>.js` 的文件名（构建结束即记下，写进 `release-log.md`）。
- 采样脚本 `scripts/check-release-health.mjs`：切流完成后 10 分钟内，每 5 分钟发 **20 次** `GET /`（共 40 次，`cache: no-store`）。
- 每一次请求记一条：`status` + HTML 中是否出现 `index-<hash>.js`。
- **成功率 = 命中「`status === 200` 且 HTML 引用新 hash」的次数 / 40**；分母固定 40，因此**不存在分母为零**的情况；网络失败、超时、5xx 一律计为未命中。
- 判定：`< 95%`（即 40 次里命中 < 38 次）→ **停止发布**并按「开关双态操作」关写；`>= 95%` 通过。脚本把 40 条原始记录写进 `docs/plans/release-runbook.md`，可逐条复算。
- 旧 bundle 请求不单独统计：只要页面 HTML 还引用旧 hash，就算未命中（这正好是"缓存没换新"的表现，属于要拦的情况）。

**5xx 判据的两个门禁夹具（必须两个都过，否则判据不可用）**：

| 夹具 | 构造 | 期望 |
|---|---|---|
| 不触发 | 30 分钟窗口内 100 次请求、2 次 5xx（率 2% 但绝对数 2 < 5） | **不停止发布** |
| 触发 | 30 分钟窗口内 100 次请求、5 次 5xx（绝对数 ≥ 5 且率 5% > 1%） | **停止发布**并回退到 `candidateRollbacks` 内部署 |
| Worker 发布后（Pages 未发） | Worker 端点 5xx 超「可判定定义」里的统一 5xx 判据（率 > 1% **且** 绝对数 ≥ 5，窗口 30 分钟，端点范围 = `/api/feed*`、`/api/records*`、`/api/health`） | 只能退到 `candidateRollbacks` 内的部署 ID（见 §0 登记表） | `records.client_key` 新写入的数据 | 用旧客户端夹具调 `POST /api/feed`（开关开时）断言 `201`；调 `POST /api/records`（无 `clientKey`）断言 `201` 且响应含 uuid；新字段被旧页面忽略不报错 |
| Pages 发布后 | 任一页判白屏 / 4xx 或 5xx 超阈值（判据见下「可判定定义」） | Pages 回滚到上一部署 ID（记录在册），**回退后立即断言已撤回帖子仍不可见** | 用户 localStorage 不清、D1 不回滚 | 冒烟清单（见下）按端点契约全绿；AI 探测 `X-AI-Model` 精确等于本次 `AI_MODEL` 值 |
| 开关开启后（`FEED_WRITE_ENABLED=1`） | **当前 bundle 发布成功率 < 95%**（判据见下方「当前 bundle 发布成功率」定义），或 **当前 bundle 发出的请求**出现 `unknown_field`（旧 bundle 触发属兼容矩阵预期，只计数不停机；**4xx 门禁的分子与分母都排除「`x-orix-build` 为旧 build 且返回 `unknown_field`」的请求**，基线按同一规则重算；旧版本计数单列，不影响门禁） | 见「开关双态操作」关闭流程 | 已发布内容不删 | 合法 POST → `201`；带 `privateNote` → `400 unknown_field`；`/api/feed` 列表 200 |
| 开关关闭后（`FEED_WRITE_ENABLED=0`（**撤回也属于写**：关闭期间 `DELETE /api/feed/:id` 返回 503 `feed_write_disabled`，前端提示"停写维护中，稍后再撤回"，按钮不隐藏、不静默失败） / `RECORDS_WRITE_ENABLED=0`） | — | — | D1 行数与字段值均不变 | 对**每个受控方法**各发一次"会话+载荷均合法"的请求，断言 503 + 对应错误码；再比对该行 `deleted_at/updated_at/question/ai_interpretation/user_note/moving_line` 前后**逐字段相等**；列表与详情仍 200 |

**「首屏白屏」与「4xx 上升」的可判定定义（值班人员按此判定，不再靠肉眼）**

| 指标 | 判据 | 采样 | 阈值 |
|---|---|---|---|
| 白屏 | 页面 `load` 后 3s 内，满足任一：①`document.querySelector('main') === null`；②`main.textContent.trim().length === 0`；③`main.getBoundingClientRect().height < 100` | 每条冒烟 URL 采样 5 次（间隔 2s），≥ 3 次命中即判白屏 | 任一 URL 判白屏 → 停止发布 |
| 4xx 上升 | `POST /api/feed`、`POST /api/records` 的 4xx 率 | 窗口 = 发布完成后 30 分钟；基线 = 发布前 7 天同时段同端点的中位数率 | 率 > 2×基线 **且** 绝对 4xx 数 ≥ 10 → 停止发布 |
| 5xx 上升 | `/api/feed*`、`/api/records*`、`/api/health` 三个前缀的 5xx 率（30 分钟窗口） | 同上 | 率 > 1% 且绝对数 ≥ 5 → 停止发布 |
| 读取可用 | `GET /api/feed`、`GET /api/records` 各 3 次 | 发布后立即 | 出现 ≥ 1 次非 200 → 停止发布 |

| 项 | 方法与路径 | 期望 |
|---|---|---|
| 首页 | `GET https://orix-studio.pages.dev/` | 200，HTML 含「今日卦境」 |
| 图鉴 | Playwright 打开 `/codex`，断言导航响应 200，且 `main h1` 唯一、文本 `=== "六十四卦图鉴"`（当前实值，见 `src/pages/Codex.tsx:14`） | 200 + 标题精确匹配；期望值来自 `tests/fixtures/page-smoke.json`（批次 0 冻结） |
| 单卦 | `GET /hexagram/1` | 200 |
| AI 探测 | `POST /api/proxy/anthropic/v1/messages`，body `{model:"minimax-m3",max_tokens:16,messages:[{role:"user",content:"你好"}]}` | 200，`X-AI-Mode: demo`，`X-AI-Model` 精确等于生产 `AI_MODEL`（默认 `deepseek-v4.1-flash`），记录响应头实际值 |
| 撤回可见性 | `GET /api/feed/:撤回过的id` | 404（若该批包含撤回功能） |

### 0.6 演练的两级执行方式

| 级别 | 何时做 | 环境 | 证据要求 |
|---|---|---|---|
| **本地预演（G0 必需）** | 批次 0 内完成，无需生产权限 | `worker/` 本地 miniflare D1 + `wrangler dev`；Pages 用 `wrangler pages dev dist --d1=DB=zhouyi-db` | 手册中逐条贴：命令、退出码、关键输出（迁移行数、`/api/feed` 状态码、`SELECT count(*)` 前后值） |
| **生产演练** | 每个上线批次的发布当日 | 生产 Pages/Worker/D1 | 手册中逐条贴：日期、部署 ID、命令、实际响应头与状态码、通过(Y/N) |

**G0 判定规则（只判基线可执行项）**：G0 只检查「本地预演」表中**仅依赖当前基线**的行（迁移兼容、命令可用性、数据保留），全部 `PASS` 且带输出摘录；依赖新功能的断言不在此判，登记到下表的「候选构建门禁」；任一 `FAIL` 或空白 → G0 不通过，禁止进入批次 1。

**候选构建门禁（G1-N，随任务实现后执行）**

| 门禁 | 触发时机 | 需要的候选构建 | 通过条件 | 阻断的生产动作 |
|---|---|---|---|---|
| G1-feed | 1.0+1.1 实现后、首次生产变更前 | 本地 Worker（含开关与软删）+ 本地 Pages | 42 行矩阵全绿 + `FEED_WRITE_ENABLED=0` 时 503 且行数不变 + 旧载荷 201 | 仅阻断 feed 相关代码的首次发布 |
| G1-records-local | **本地**已应用 `0004` 的 D1（与生产迁移时间无关）+ 候选 B | 本地 Worker + 本地 D1 | **逐条通过 §1.2a POST 结果表的 6 类断言（201/200/400/415/401/503）**；200 另验"同键仅一行"，401/503 另验"无新写入且既有记录可读" | 仅阻断「发布候选 B」 |
| G1-ai | 1.3 实现后 | 本地候选构建 + 可控 SSE 桩 | §1.3 的七场景用例全绿（不依赖真实网关） | 仅阻断 AI 相关代码的首次发布 |
| G1-proxy | 1.5 实现后 | 本地候选构建 + 本地 D1 | 并发 10 → 3 个 200；存储故障 → 503 且读仍可用 | 仅阻断 1.5 限流代码的首次发布 |

每个 G1-N 通过后把「版本 + 命令 + 退出码 + 关键输出」写入手册；未通过不得进入该门禁对应的生产动作（见下表「阻断的生产动作」列）。

**生产阶段门禁（P0/P1 每阶段前执行）**：每次生产变更前，核对「本阶段适用的场景行 + 执行人 + 回退目标」三项齐全；变更后立即补齐实测结果；该阶段任一 `FAIL` → 不得进入下一发布阶段（不是回到 G0 重判）。

**演练记录字段（每行必填）**：场景 / 环境 / 部署 ID 或本地版本 / 执行命令 / 实际输出片段 / 通过(Y/N) / 日期。

**"生产演练"的环境定义（避免与"本地预演"混淆）**：用 Cloudflare Workers 的**版本（version-id）**做演练，不动线上流量超过 60 秒——先 `wrangler versions upload` 得到候选 A/B 的 version-id（此时未接流量），演练时 `wrangler versions deploy <version-id>` 切流，跑断言，再 `wrangler versions deploy <演练起点 version-id>` 切回。演练起点必须**事先登记在手册的 `drillRollbacks` 清单**（与 `candidateRollbacks` 分开登记）；切回目标不在该清单即违规——这样"不得默认上一部署"对演练同样成立；演练行登记的是 **version-id 序列**，不是页面部署 ID。D1 用生产库，但写入只落在 `drill-` 前缀的测试行，演练后按前缀清理。

**分端点写开关（两个，互不替代）**

| 开关 | 作用端点 | 默认 | 关闭后行为 | 用途 |
|---|---|---|---|---|
| `FEED_WRITE_ENABLED` | `POST /api/feed`、`DELETE /api/feed/:id` | `0`（批次 1 上线后才开） | `503 {"error":"feed_write_disabled"}`，D1 不写入；读取照常 | 社区发布故障隔离 |
| `RECORDS_WRITE_ENABLED` | `POST /api/records`、`PATCH/DELETE /api/records/by-client-key/:clientKey`（只影响写；`GET` 始终 200） | `1` | `503 {"error":"records_write_disabled"}`，D1 不写入；`GET /api/records` 与详情照常返回既有记录 | **无合格 Worker 回退目标时**隔离记录写入故障 |

**值班决策表（按故障现象查表，禁止凭印象选开关）**

| 故障现象 | 判定方式 | 只允许执行的动作 | 明文禁止 |
|---|---|---|---|
| 发帖/删帖异常（`POST /api/feed` 5xx 或 4xx 上升） | 一组三写：`POST /api/feed` 新建 → `DELETE /api/feed/:id` 删掉刚建的；两者都应符合开关状态 | `FEED_WRITE_ENABLED=0` | 不许动 `RECORDS_WRITE_ENABLED` |
| 记录写入异常（`POST /api/records` 5xx 或超时） | 一组三写：`POST /api/records` 新建 → `PATCH /api/records/by-client-key/:clientKey` 改 `userNote` → `DELETE /api/records/by-client-key/:clientKey`；三者都应符合开关状态 | `RECORDS_WRITE_ENABLED=0` | 不许动 `FEED_WRITE_ENABLED` |
| 两者同时异常 | 两套三写各打一轮 | 两个开关都关 | — |
| 读取异常（`GET /api/records` 非 200） | `GET /api/records` | **不关任何写开关**（关写不解决读） | 不许用关开关「掩饰」读取故障，直接前滚修复 |
| 只影响某用户/某条数据 | 复现该 id | 人工修数据 | 不许全局关写 |

**无合格回退目标时的动作**：社区写入故障 → `FEED_WRITE_ENABLED=0`；记录写入故障 → `RECORDS_WRITE_ENABLED=0`；两者都只停写、不停读。演练必须断言：①对应端点返回约定 503；②`SELECT count(*)` 与关闭前相等（无新增行）；③既有记录列表与详情仍可读（各打一次，断言 200 + 条数不变）。

**实测时限**：记录「改值 → `wrangler versions upload` + `wrangler versions deploy` 完成 → 首个请求返回新行为」的真实耗时（目标 `< 60s`，以实测为准），写入手册。Pages 侧同名变量只用于前端隐藏入口（视觉层），不作为安全边界。

**候选版本首次生产切流 = 独立发布阶段（不是"准备工作"）**：切流前必须先在 `release-log.md` 登记四件事 —— 锁持有人、切流前正在服务的 version-id、切回的目标 version-id、60 秒超时后的处置动作（默认：立即切回）；切流后 60 秒内跑一次 `GET /health` + 一次读端点冒烟，任一失败立刻切回。

切流记录行（缺一列即视为未完成，该阶段不得放行）：`环境 | 起止 version-id | 命令 | 退出码 | /health 状态 | 读端点状态 | 数据前后比对 | 切回耗时(s) | 执行人 | 日期`。

### 0.7 回退命令表（手册中逐条填写目标 ID 与实测输出）

| 对象 | 查询命令 | 回退命令 | 备注 |
|---|---|---|---|
| Pages | `npx wrangler pages deployment list --project-name=orix-studio` | Cloudflare Dashboard → Pages → orix-studio → Deployments → 目标部署 → `Rollback to this deployment`（CLI 无回滚子命令）；记录执行前后的部署 ID | 回退只换前端产物，不动 D1 |
| Worker | `cd worker && npx wrangler deployments list`（查哪个 version 在接流量） | `cd worker && npx wrangler versions deploy <version-id>` | 目标必须来自 `candidateRollbacks` |
| D1 迁移 | `npx wrangler d1 migrations list zhouyi-db --remote` | **不执行 `DROP`/回退结构**；只允许前滚补迁移 | 数据与列永久保留 |
| 写开关 | 见上表 | 持锁 → `npx wrangler versions secret put <FLAG>`（生成**未接流量**的新版本，记下返回的 version-id）→ 核对 version-id → 只执行一次 `npx wrangler versions deploy <version-id>` → 按端点核对受控写/读 + 数据前后快照 | 每次变更后按「一组三写」核对 |

每条回退执行后**立即**按端点契约逐条核对（不是统一要求 200）：

| 端点 | 回退后应得 | 额外核对 |
|---|---|---|
| `GET /`、`GET /codex`、`GET /hexagram/1` | 200 + 白屏判据通过 | 页面 `main` 存在且非空 |
| `GET /api/feed` | 200 | `records` 数组长度与回退前一致 |
| `GET /api/records` | 200 | 既有记录仍可读；响应含旧字段（`id`/`createdAt`）与新字段（`clientKey`/`legacy`） |
| `POST /api/feed`（开关开） | 201 | — |
| `POST /api/feed`（开关关） | 503 + `feed_write_disabled` | `SELECT count(*)` 不变（**这是通过，不是失败**） |
| `POST /api/records`（开关关） | 503 + `records_write_disabled` | `SELECT count(*)` 不变（**通过**） |
| `GET /api/feed/:已撤回id` | 404 | — |

结果、状态码与时间戳写入手册对应行。

### 0.8 视觉验收统一规则（2.4 / 3.2 / 3.3 共用，不得各自另立口径）

| 概念 | 定义 |
|---|---|
| **门禁基线** | **变更前提交（parent commit）**在同一环境（Chrome 版本 + 字体 + 视口 + 测试数据）采集的截图 `before/`；不使用批次 0 存档、不使用「发布后再采」的基线 |
| **通过条件** | `after/` 与 `before/` 比对：**未登记区域差异像素数 = 0**；已登记差异必须在 `docs/mockups/visual-regression/allowlist.json` 内（随门禁脚本一并创建），每项含 `{ case, viewport, selector, rect, maxDiffPixels }`，在 `maxDiffPixels` 预算内即通过 |
| **环境稳定性前置** | 同一提交连跑两次：hash 一致，或 `scripts/baseline-shots.mjs --compare` 判定差异在容差内（实测 `hexagram-detail` 4 张 `maxDelta ≤ 2`，属浏览器亚像素噪声）；不满足则先修环境，**此项本身不判定回归** |
| **存档基线** | 批次 0 的 44 张截图（4 视口 × 11 路由 × 青岚）只用于人工对照，写入 `review-log.md`，**永不作为通过条件** |
| **登记流程** | 新增允许差异需在 PR 中同时提交 allowlist 变更 + `rect` 截图裁剪 + 一句理由；无 allowlist 变更即视为回归 |
### 0.9 发布互斥（实现可并行，发布不可并行）
- **锁分支引导（首次启用必做）**：发布负责人从 `main` 创建首条提交 `unlock: initialized` 推到 `refs/heads/release-lock`，并在 GitHub 上对该分支开启「禁止删除 / 禁止强推」。抢锁脚本若 `git ls-remote` 看不到该分支 → 打印 `发布锁未初始化` 并以退出码 2 结束，**不得回退到 `origin/main`**（`main` 上没有锁语义，回退会误判为"空锁"）。
- **抢锁成功判据**：两个执行者同时 `push` 时，只有一人快进成功；另一人收到 non-fast-forward 后必须重新读取 tip，重试或放弃，禁止 force。手册登记一次"双人同时抢锁"的实测结果（谁赢、另一个的报错原文）。

| 生产对象 | 互斥范围 | 规则 |
|---|---|---|
| Worker | 一次只允许一个发布/配置变更在飞 | 从「阶段前核对」开始，到「冒烟完成 + 部署 ID 登记」结束，期间其他任务**不得** `wrangler deploy` 或改 `wrangler` 变量/secret |
| Pages | 同上 | 期间其他任务不得 `wrangler pages deploy` 或改 Pages 环境变量 |
| D1 | 迁移串行 | 一次只有一个迁移在飞；迁移期间不得有 Worker 发布 |

**跨对象发布顺序固定**：D1 → Worker → Pages → 写开关；任何一步失败则停下，后续步骤不执行。
**故障处置优先**：进入值班处置（关写开关）时，先暂停同一对象的排队变更，处置完成后才允许继续发布。
**发布锁必须是原子的**（`release-log.md` 只是日志，不是锁）：锁是 `refs/heads/release-lock` 上的**追加式提交链，永不删除**——这样"抢锁"和"放锁"都是同一种原子操作（快进推送），不存在"删除分支时误删别人新锁"的窗口。

- **抢锁**（可直接照抄的命令）：
  ```bash
  # 1) 远端锁分支必须存在；不存在或查询失败都不许猜
  git ls-remote --exit-code --heads origin release-lock >/dev/null || { echo "发布锁未初始化（或远端不可达），停止"; exit 2; }
  git fetch origin release-lock || { echo "fetch 锁分支失败，停止"; exit 2; }
  git checkout -B lock-work origin/release-lock
  # 2) 先确认当前锁是"已释放"状态，否则放弃
  git log -1 --format=%s origin/release-lock | grep -q "^unlock:" || { echo "锁被占用，放弃"; exit 1; }
  git commit --allow-empty -m "lock: <对象> by <操作者> @ $(date -u +%FT%TZ)"
  git push origin HEAD:refs/heads/release-lock
  ```
  **绝不从 `origin/main` 建锁**（main 没有锁语义，会被误判为空锁）。空提交的父提交就是当前 tip，因此"追加"是快进；远端只接受快进：若期间别人已追加提交，推送被拒（`! [rejected] (non-fast-forward)`）→ 抢锁失败，重新 fetch 再决定等待或询问。
- **放锁**：`git fetch` 后 `git commit --allow-empty -m "unlock: <对象> by <操作者> @ <UTC> result=<smoke-passed|incident-closed>"`，同样 `git push origin HEAD:refs/heads/release-lock`（快进）。**放锁前必须满足**「冒烟通过 **或** 事故处置结束」且部署 ID 已登记；被拒说明已被接管，不得强推（`--force` 一律禁止）。
- **判断"当前锁被谁持有"**：读 tip 提交信息最后一条 `lock:` / `takeover:`（未被 `unlock:` 覆盖即持有中）；`takeover:` 视同新的 `lock:`。
- 发布失败需要停写/回退时，**持锁者保留锁、在同一把锁内**完成停写、回退或前滚（这些动作本身就是部署，不必二次抢锁）；持锁者失联时，值班负责人先暂停全部发布、确认没有部署在飞，再追加 `takeover:` 提交接管，并记入 `release-log.md`。
- 一次性动作（`wrangler pages secret put`、改环境变量、D1 迁移）同样必须先抢这把锁 —— 它们无法被"事后回滚"。

### 0.10 首次迁移的前置（写保护先于结构变更）

- **问题**：`0004` 加列/建索引前，线上旧 Worker **尚无** `RECORDS_WRITE_ENABLED` 这个停写手段。
- **这是 §0.9「D1 → Worker → Pages → 开关」的显式例外**，只在「首次记录迁移」这一次成立；之后的发布仍按 §0.9 的固定顺序。
- **顺序（写进 §4 依赖图；候选 A/B 各自登记部署 ID）**：
  1. `G1-records-guard`（**本地**）：候选构建 A = 只加 `RECORDS_WRITE_ENABLED` 与 `record_not_found` 契约、**不涉及新列**的 Worker；本地全绿后发布 A。
  2. `G1-records-local`（**纯本地**，不依赖生产迁移）：候选缓存 B = 含 `clientKey` 逻辑的 1.2a Worker，在**本地已应用 `0004` 的 D1** 上通过 §1.2a 的 6 类 POST 断言 + 同键幂等 + PATCH/DELETE 契约；此门禁在**发布候选 B 之前**完成即可，与远端迁移先后无关（它只读本地 D1）。
  3. 生产验证 A：开关 `0` → `POST /api/records` 返回 `503 records_write_disabled`；读取 200；再切回 `1` → 写入 201。两向都留输出。
  4. 抢锁 → 远端执行 `0004` → **`P-records-post-migration`（生产门禁）**：用候选 A 在真实数据上跑读写冒烟（列存在但未使用），必须全绿才允许发 B。
  5. 发布 B（从 A 升到 B）。
- **门禁命名对照（避免"G1-records 到底在迁移前还是后"的歧义）**：`G1-records-guard` / `G1-records-local` 都是**本地**门禁：前者在发布候选 A 之前，后者**在发 B 之前**（可在 0004 前后任意时刻跑，因为它只读本地 D1）；`P-records-post-migration` 是**唯一**要求"远端迁移已完成"的门禁。
- **阻断范围**：G1 门禁只阻断 §0.6 表里指定的那一个生产步骤，不是"所有生产变更的前置"；`G1-records-local` 是**并行本地分支**，唯一作用是给"发布候选 B"放行，与 `0004` 的先后无关。
- **迁移失败（唯一流程，§8 只引用本段）**：立即停止后续发布 → 查实际结构（`PRAGMA table_info(records)`、`PRAGMA index_list(records)`、迁移登记表）→ **只补执行确认缺失的语句**（不整句重跑、不撤列、不清数据）→ 结构与迁移登记一致 + 旧 Worker 读写冒烟通过 → 才解锁继续。**演练归属**：
  - 远端执行 `0004` 前只要求两项：**D3（本地半迁移演练）** 与 **D1′（只含 `RECORDS_WRITE_ENABLED` 的候选 A 回退演练：A↔A 前一个 version）**；
  - **D2（拆两行：D2-records 记录停写、D2-feed 社区停写+撤回可见性）** 在候选 A 发布之后、远端 `0004` 之前完成（它需要 A 的开关已存在）；
  - **D1（A↔B 回退）与 D4（回退后撤回帖不可见）** 在**发布候选 B 之前**完成——演练里的 A/B 都取自 `candidateRollbacks` 已登记的 version，因此不违反 §0「不得默认上一部署」的规则。
  - 缺任一项即不得进入对应步骤。
- **演练必测**：①迁移只执行一半（手工只跑 `ALTER TABLE`）时，旧 Worker 仍符合各自契约（读 200 / 建 201 / 改 200 / 删 204）；②补跑 `CREATE UNIQUE INDEX` 后再验一次；③开关为 `0` 时写 503、读 200。



## 批次 1｜信任与正确性（6–10 人日，不含历史数据回填）

### 1.0 发布载荷 Schema + 兼容矩阵（先写，编译期即生效）

**唯一事实来源**：`src/data/publish-schema.json`。前端 `src/lib/publishSchema.ts` 直接 `import schema from '../data/publish-schema.json'` 做归一化；Worker 侧**不跨目录 import**（Wrangler 打包根是 `worker/`，外面的相对路径不可靠），而是：

1. `scripts/sync-publish-schema.mjs`（新增）把 `src/data/publish-schema.json` 原样复制到 `worker/src/data/publish-schema.json`（**生成物，加入 `.gitignore`**）；
2. 该脚本挂在 worker 的 `prebuild` 上（`worker/package.json` 的 `"build": "node ../scripts/sync-publish-schema.mjs && tsc --noEmit"`），并在根 `npm run build` 前也跑一次，保证两边同时新鲜；
3. `worker/src/lib/publishSchema.ts` `import schema from '../data/publish-schema.json'`；
4. `tests/lib/publishSchema.test.ts` 断言「副本与 `src/data/publish-schema.json` 逐字节相等」，副本过期即测试失败。

字段定义只在源 JSON 里改一次；**行为一致性**由共享夹具 `tests/fixtures/publish-matrix.json`（42 行）保证——前端归一化测试与 Worker 校验测试跑同一份夹具、断言同一组期望，两侧实现不允许各自维护一份样例。

| 字段 | 类型 | 必填 | 空值语义 | 取值约束 | 非法响应 |
|---|---|---|---|---|---|
| `question` | string | 否 | **未勾选=省略该键**；显式 `null` 或 trim 后空串 → 归一化为 null（不落库） | 有值则 trimmed 1–200 | 400 `field_invalid:question` |
| `mainHexagramId` | number | 是 | — | 1–64 整数 | 400 `field_invalid:mainHexagramId` |
| `changedHexagramId` | number\|null | 否 | null 合法 | 1–64 或 null | 同上 |
| `movingLine` | number\|null | 否 | null 合法 | 1–6 或 null | 400 `field_invalid:movingLine` |
| `summary` | string | 是 | — | trimmed 长度 1–500 | 400 `field_invalid:summary`（**落库列名不变：写入 `shared_posts.ai_summary`**，读回时叫 `post.aiSummary`；改名会破坏旧客户端与既有数据） |
| `note` | string\|null | 否 | null=不公开手记 | 长度 ≤ 500，去控制字符 | 400 `field_invalid:note` |
| `nickname` | string\|null | 否 | null=匿名 | 长度 ≤ 20，去控制字符 | 400 `field_invalid:nickname` |

**持久化映射（发布载荷唯一写入路径，缺一行即为未定义）**：

| 载荷字段 | D1 列 | 读回键（`GET /api/feed/:id`） | 可空 | 备注 |
|---|---|---|---|---|
| `mainHexagramId` | `shared_posts.main_hexagram_id` | `post.mainHexagramId` | 否 | 标题来源 |
| `changedHexagramId` | `shared_posts.changed_hexagram_id` | `post.changedHexagramId` | 是 | |
| `movingLine` | `shared_posts.moving_line` | `post.movingLine` | 是 | |
| `question` | `shared_posts.question` | `post.question` | 是 | 正文来源之一 |
| `summary` | `shared_posts.ai_summary` | `post.aiSummary` | 否 | 列名沿用 `ai_summary`，不改名 |
| `note` | `shared_posts.note` | `post.note` | 是 | 正文来源之一（优先展示） |
| `nickname` | （不落 `shared_posts`）由服务端写入会话用户档案；只影响 `post.authorNickname` | `post.authorNickname` | 是 | 未登录/匿名帖为 null |

**AI 正文不进入社区发布载荷**：`aiInterpretation` 只存在于本人 `records` 表与本地缓存，公开详情不返回它（旧载荷若携带该键 → 400 `unknown_field`，与其它 Schema 外键同规则）。

**兼容矩阵**（只兼容下列旧载荷，其余一律 400）：

| 旧载荷形态 | 处理 |
|---|---|
| `{ mainHexagramId, summary, nickname? }`（无 question/movingLine） | 接受，缺失字段补 null |
| 含 `privateNote` / `userId` / `authorId` / `records` / `savedCloudId` / 任何未知键 | 400 `unknown_field`（响应含 `{"error":"unknown_field","field":"<name>"}`），前端提示「请刷新页面后再发布」 |
| `Content-Type` 非 JSON | 415 |
| 超过 16KB 请求体 | 413 |

**逐字段归一化（唯一实现，`normalizePublishPayload()` 前后端共用同一份夹具）**：

| 输入形态 | 必填字段（`mainHexagramId`/`summary`） | 可选字段（`question`/`nickname`/`changedHexagramId`/`movingLine`/`note`） |
|---|---|---|
| 键缺失 | **400** `field_missing:<field>` | 省略（不写入请求体） |
| 显式 `null` | **400** `field_invalid:<field>` | 归一化为 `null` |
| `""` / 纯空白 | **400** `field_invalid:<field>` | 归一化为 `null` |
| 越界 | 400 `field_invalid:<field>` | 400 `field_invalid:<field>` |
| 类型错误 | 400 `field_invalid:<field>` | 400 `field_invalid:<field>` |
| 合法值 | 通过 | 通过 |

旧载荷「缺失字段补 null」**只发生在校验通过后的持久化映射**，不改变校验结果。
**只有一份夹具**：`tests/fixtures/publish-matrix.json`（唯一行 ID `P01…P42`，见下），不再有第二份 `publishPayloads.json`。

**空值规则只有一处**：`normalizePublishPayload()` 的判定**完全由上表「逐字段归一化」表驱动**——必填字段的 `null` 或空白 → `400 field_invalid:<field>`；只有**可选**字段才归一化为 `null`。本节不再另列"null→null"之类的通用规则，矩阵逐项执行上表。

**唯一验收矩阵文件**：`tests/fixtures/publish-matrix.json` 是前后端**同一份**用例来源，7 字段 × 6 形态 = 42 行，行 id `P01…P42`。六形态固定为：**①缺失 ②显式 null ③空串 / 纯空白（同一行的两个输入变体，分别执行，共 2 次） ④越界 ⑤类型错误 ⑥合法值**；行 id 不变，变体以 `caseId` 区分（如 `P03a` 空串、`P03b` 纯空白「   」）。

- 成功行：`{ "id": "P01", "input": {...}, "expect": { "ok": true, "status": 201, "normalizedPayload": {...}, "storedFields": {...} } }`
  - `normalizedPayload`：前端 `buildPublishPayload` 应产出的**完整载荷对象**（逐键深比较，含「未勾选键必须不存在」）。
  - `storedFields`：Worker 落库后应读到的**列值**（省略键与显式 `null` 在 SQL 里都落为 NULL，**测试不区分二者**，只断言最终列值为期望值；响应体字段才是区分点）。
- 失败行：`{ "id": "P02", "input": {...}, "expect": { "ok": false, "status": 400, "error": "field_invalid:question" } }`

前端测试 `tests/lib/publishSchema.test.ts`：逐行断言 `ok`、`normalizedPayload` 深度相等，**失败行还断言 `error` 逐字相等（失败行 `status` 为 400）**；Worker 测试 `tests/worker/feed-payload.test.ts` **读同一个 JSON**：逐行断言状态码、`error` 逐字相等、且落库字段与 `storedFields` 深度相等（查询后比对，不比对响应体）。两测试都断言「行数 = 42 且 id 集合完全一致」。另加 1 行 `LEGACY-1`（旧客户端夹具，期望 201）单独存放，不计入 42 行。

### 1.1 发布确认与撤回
- **动作**：`src/components/sections/PublishConfirm.tsx`（两外观共用）；字段勾选默认**全不勾**，勾选后才进请求体；D1 迁移 `0003_feed_soft_delete.sql` 只加 `deleted_at TEXT NULL`；`DELETE /api/feed/:id` 仅作者、软删；列表/详情 `WHERE deleted_at IS NULL`。
- **发布顺序**：迁移 → Worker（兼容旧载荷）→ Pages（确认层）→ `FEED_WRITE_ENABLED=1`。
- **验收**：①取消零请求（DevTools 无 POST）；②未勾问题/备注时请求体不含该键（单测断言 `JSON.stringify(payload)` 不含 `question`）；③作者删除后 `/api/feed` 不含、`/api/feed/:id` 返回 404；④他人删除 403；⑤兼容矩阵首个旧载荷 201；⑥含 `privateNote` 返回 400 `unknown_field`，前端 toast 文案匹配。

**作者身份契约（撤回权限的唯一来源）**：
- 发帖：请求体**只允许 Schema 内的键**；携带任何 Schema 外的键（含 `userId`、`authorId`、`id`）→ `400 {"error":"unknown_field","field":"<name>"}`，**不写 D1**；通过校验后才以**会话解析出的 `userId`** 写入 `shared_posts.user_id`。
- 撤回：只比对 `post.user_id === session.userId`；**不接受** body/query 中的作者标识。
- 无有效会话 → `401 {"error":"unauthenticated"}`；非作者 → `403 {"error":"not_author"}`；**旧帖 `user_id IS NULL`（匿名历史帖）→ 403 `not_author`**，两种 403 均**不更新** `deleted_at`。
- 集成测试：作者首次撤回 `204` 且 `deleted_at` 非空；重复撤回仍 `204`、`deleted_at` 保持首次的值（不刷新） / 他人 403 且 `deleted_at` 仍为 NULL / 匿名旧帖 403 / 未登录 401 / 重复撤回幂等 204；**另加两条**：带 `userId` 的发布请求 → 400 `unknown_field` 且 D1 无新行；带 `authorId` 同理。

**创建接口的成功响应（撤回演练依赖它，必须写死）**：`POST /api/feed` 成功返回 `201`，响应体固定为 `{ "post": Post }`（`Post` 即下方详情契约里的 post 对象，字段一致）；**帖子 ID 只在这一个位置：`post.id`（string）**，不存在 `id` 顶层字段、也不存在 `data.postId`。撤回演练从该值取 id 调 `DELETE /api/feed/:id`。删除成功 `204` 无正文；重复删除 `204`（幂等）。

**详情接口契约（`GET /api/feed/:id`，供 §2.3b 直链分享；字段名与 `worker/src/routes/feed.ts` 现状一致，不改名）**：

响应外层固定为 `{ "post": Post, "replies": Reply[] }`（**不是**直接把 post 摊平在顶层）：

| 字段 | 类型 | 可空 | 说明 |
|---|---|---|---|
| `post.id` | string | 否 | 帖子主键 |
| `post.mainHexagramId` | number(1–64) | 否 | 本卦；**标题来源**：前端用它在 `hexagrams.json` 里取卦名 |
| `post.changedHexagramId` | number(1–64) \| null | 是 | 变卦，无动爻时为 null |
| `post.movingLine` | number(1–6) \| null | 是 | 动爻 |
| `post.question` | string \| null | 是 | **正文来源之一**；为空则不渲染该块 |
| `post.aiSummary` | string \| null | 是 | **发布载荷 `summary` 的原值**（列名 `ai_summary` 沿用现状）；未发布时为 null。前端展示顺序：`note` → `aiSummary` → `question` |
| `post.note` | string \| null | 是 | 作者手记；为空则不渲染该块 |
| `post.replyCount` | number | 否 | 回复数快照 |
| `post.createdAt` | string | 否 | ISO 8601（D1 存文本，原样返回） |
| `post.authorId` | string \| null | 是 | 仅用于前端判断"是否我发的"，**不渲染**给他人 |
| `post.authorNickname` | string \| null | 是 | null → 前端显示"匿名" |
| `replies[]` | array | 否 | 元素为 `{ id: string, content: string, createdAt: string, authorId: string\|null, authorNickname: string\|null }`；无回复时为 `[]` |

- 鉴权：**不要求登录**（社区内容公开）；唯一过滤条件是 `deleted_at IS NULL`（0003 之后）。
- 404（统一 `{"error":"PostNotFound"}`，沿用现有错误码）：id 不存在 / 已软删。
- `Cache-Control: no-store`（撤回后必须立刻 404，不能被 CDN 缓存）。
- 测试：未登录 200 且标题（由 mainHexagramId 映射的卦名）与正文（question / note 至少一块）可见；撤回后 404；不存在 404；`note` 与 `question` 皆空时 200 且不渲染空块；`replies` 为空时渲染"暂无回复"。

### 1.2 记录身份：单一 `clientKey`（拆成四步，各自可独立发布）

**统一规则**：`clientKey` 一律是 **RFC 4122 UUID** 字符串（`^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`），
新记录用 `crypto.randomUUID()`（v4）；历史回填用 **UUID v5**（命名空间固定 + 云端行主键）派生，保证确定、唯一、格式合法。

#### 1.2-0 迁移（**必须先于 1.2a 发布**）

**前置扫描（0004 前必做）**：`records.id` 是 `text` 主键，而旧路由用 `^\d+$` 判断"是否数字 id"。上线前对生产跑一次只读扫描：

```sql
SELECT COALESCE(COUNT(*),0) AS total,
       SUM(CASE WHEN id GLOB '[1-9]*' AND id NOT GLOB '*[^0-9]*' THEN 1 ELSE 0 END) AS k1,  -- 首位 1-9、全数字
       SUM(CASE WHEN id GLOB '0*' AND length(id) > 1 AND id NOT GLOB '*[^0-9]*' THEN 1 ELSE 0 END) AS k2, -- 首位 0、长度>=2、全数字（如 007）
       SUM(CASE WHEN (id GLOB '[1-9]*' AND id NOT GLOB '*[^0-9]*') OR (id GLOB '0*' AND length(id) > 1 AND id NOT GLOB '*[^0-9]*') THEN 0 ELSE 1 END) AS k3 FROM records; -- 其余（k3 = total - k1 - k2，由构造保证）

      -- 夹具：`7`→k1、`007`→k2、`0`→k3、`a1b2`→k3 ⇒ 期望 k1=1, k2=1, k3=2, total=4（断言 k1+k2+k3 = total）。

- **主键三类划分（唯一契约，不做人工判断）**：

  | 类别 | 判定 | 旧路径（`/api/records/<id>`） | 新路径（`/api/records/by-client-key/:clientKey`） |
  |---|---|---|---|
  | K1 十进制正整数 | `^[1-9]\d*$` | 命中 `id` 分支 | 命中的是同一行 |
  | K2 带前导零（如 `007`） | `^0\d+$` | **404 `record_not_found`**（设计如此） | 正常命中 |
  | K3 非数字（UUID / 含字符） | 其余 | **404** | 正常命中 |

  - K2/K3 的旧路径 404 属**已知限制**，记入 §6；**发布不因它们存在而被阻断**。
  - 迁移与回填一律按 TEXT 原样绑定（不转数字、不去前导零）；K2/K3 记录同样会生成 UUID v5 的 `client_key`。
  - 前置扫描结果只用于记录规模（K1/K2/K3 各多少），不改变发布判定。

**迁移脚本**：`worker/src/db/migrations/0004_add_client_key.sql`
```sql
ALTER TABLE records ADD COLUMN client_key TEXT;
CREATE UNIQUE INDEX idx_records_user_client_key ON records(user_id, client_key);
```
（只加列/加索引，不动既有列；`client_key` 允许 NULL 直到回填完成。）
**门禁**：远端执行后，用**当前生产 Worker**跑一遍读写冒烟：创建 **201**、查询/更新/删除 **200/200/204**，全部符合契约才允许发 1.2a。

### 1.2a 兼容写入（先发）
- 本地新建记录写 `clientKey`（v4）。
- **旧客户端不带键**：`POST /api/records` 缺 `clientKey` 时由 Worker 生成 v4 并持久化，响应回带；旧客户端不需要改也能继续用。
- **同用户同键重试**：`INSERT ... ON CONFLICT(user_id, client_key) DO UPDATE SET updated_at=excluded.updated_at RETURNING *` → 返回已有记录（幂等，不产生第二行）；不同用户同 UUID 互不影响。

**写入契约（`POST /api/records`，独立于详情接口）**

请求：`Content-Type: application/json`；`userId` 只从会话解析，body 里的任何用户标识一律忽略。

**唯一字段契约（`records` 表 ↔ API ↔ DTO 三列一一对应；下表是唯一实现依据，其他章节只引用）**

> 现状核对：`worker/src/db/schema.ts:54-72` 的 `records` 列为 `id(text PK) / user_id / type / question / numbers_json / region / timezone / main_hexagram_id / moving_line / changed_hexagram_id / ai_interpretation / user_note / created_at / updated_at`。**没有 `summary` 列**，因此 `summary` 不得出现在任何请求白名单或 DTO 中（旧计划里的 `summary` 是错误假设，已删除）。

| 存储列 | 请求/响应字段 | 类型与限制 | POST | PATCH | 响应中可为 `null` |
|---|---|---|---|---|---|
| `id` | `id` | string | 服务端生成 | **不可改**（400 `immutable_field`） | 否 |
| `user_id` | —（不出现在 DTO） | 会话用户 | 来自会话 | — | — |
| `client_key`（0004 新增） | `clientKey` | uuid 字符串 | 可选，缺省服务端生成 v4 | **不可改** | 否（`KeyedRecordDTO`）/ `null`（`LegacyRecordDTO`） |
| `type` | `type` | `'three-number'` \| `'daily'` | 必填 | 不可改 | 否 |
| `main_hexagram_id` | `mainHexagramId` | 1–64 | 必填 | 不可改 | 否 |
| `moving_line` | `movingLine` | 1–6 | 必填 | **可改** | 否 |
| `changed_hexagram_id` | `changedHexagramId` | 1–64 | 必填 | 不可改 | 否 |
| `question` | `question` | ≤500 | 可选 | **可改** | 是 |
| `numbers_json` | `numbers` | `[number,number,number]` | 可选 | 不可改 | 是 |
| `region` | `region` | ≤100 | 可选 | 不可改 | 是 |
| `timezone` | `timezone` | ≤100 | 可选 | 不可改 | 是 |
| `ai_interpretation` | `aiInterpretation` | ≤10000 | 可选 | **可改** | 是 |
| `user_note` | `userNote` | ≤2000 | 可选 | **可改** | 是 |
| `created_at` / `updated_at` | `createdAt` / `updatedAt` | ISO 字符串 | 服务端 | 不可改（`updatedAt` 由写操作刷新） | 否 |

**`POST /api/records` 结果表**

| 结果 | 状态码 | 响应体 |
|---|---|---|
| 新建（含服务端补键） | `201` | `{ "record": WriteRecordDTO }` |
| 同用户同键（幂等重试） | `200` | `{ "record": WriteRecordDTO }`（内容为已存在行，`createdAt` 保持首次值，`updatedAt` 刷新） |
| 字段非法（含 `clientKey` 非 UUID、越界、类型错） | `400` | `{"error":"ValidationError","details":{...}}`（**唯一形状**，沿用现网；不再有 `invalid_client_key` 这种平行错误码） |
| 非 JSON 的 `Content-Type` | `415` | `{"error":"unsupported_media_type"}` |
| 未登录 | `401` | `{"error":"unauthenticated"}` |
| 写入被关闭 | `503` | `{"error":"records_write_disabled"}` |

**类型分层（三处 DTO 是同一份字段集的三种收窄，不是三份独立类型）**

```ts
// 唯一基类型：字段严格等于上表，多一个少一个都算契约测试失败
type RecordBase = { id: string; type: 'three-number'|'daily'; mainHexagramId: number; changedHexagramId: number;
                    movingLine: number; question: string|null; aiInterpretation: string|null;
                    numbers: [number,number,number]|null; region: string|null; timezone: string|null;
                    userNote: string|null; createdAt: string; updatedAt: string }
type KeyedRecordDTO   = RecordBase & { clientKey: string; legacy: false }          // 详情 / 列表中的有键行
type LegacyRecordDTO  = RecordBase & { clientKey: null;   legacy: true  }          // 仅列表中的无键历史行
type WriteRecordDTO   = KeyedRecordDTO                                            // 写入响应：clientKey 必为 string
```

即：`WriteRecordDTO` 与 `KeyedRecordDTO` **字段完全相同**（写入响应就是 Keyed 的一个实例，故 `record.clientKey: string` 可直接读）；`LegacyRecordDTO` 只把 `clientKey` 收窄为 `null`、`legacy` 收窄为 `true`。旧客户端兼容 = **只增字段、不删字段**：`record` 内保留旧字段名原样，新增 `clientKey/legacy/updatedAt`；旧客户端忽略未知字段即可，`tests/worker/fixtures/records-legacy.res.json` 逐字段断言「旧字段值不变 + 新字段存在」。

| DTO | 出现于 | `clientKey` | `legacy` | `updatedAt` |
|---|---|---|---|---|
| `WriteRecordDTO` | `POST /api/records` 响应 | 必为 uuid | 恒 false | 有 |
| `KeyedRecordDTO` | 详情响应 + **列表中的有键行** | 必为 uuid | 恒 false | 有 |
| `LegacyRecordDTO` | 列表中无键的历史行 | null | 恒 true | 有 |

**更新/删除契约（按 `clientKey`，与写入同源）**

| 端点 | 请求 | 可改字段 | 成功响应 | 错误 |
|---|---|---|---|---|
| `PATCH /api/records/by-client-key/:clientKey` | body 只允许 `{ question?, aiInterpretation?, userNote?, movingLine? }`（即上表 PATCH 列为「可改」的四项） | 仅上述四个；其余字段一律 400 `immutable_field` | `200 { "record": KeyedRecordDTO }`（`updatedAt` 刷新） | 键格式不作为 400 条件（K2/K3 也按 `client_key` 精确匹配，未命中即 404）；未登录 → 401 `unauthenticated`；非本人或不存在的键 → **均 404 `record_not_found`**（不区分，防枚举）；值越界 → 400 `field_invalid:<field>`；写开关关 → 503 `records_write_disabled` |
| `DELETE /api/records/by-client-key/:clientKey` | 无 body | — | `204`（无正文） | 未登录 401；非本人或不存在 → 404 `record_not_found`；**重复删除 → 404**（幂等语义：第二次即「不存在」）；写开关关 → 503 |

（纯十进制、无前导零、无正负号）→ 走 `id` 分支：`WHERE id = ? AND user_id = ?`（**按 TEXT 原样绑定**）。
  - 其余（含 UUID、带前导零的 `007`、含非数字字符）→ **旧路径统一 `404 record_not_found`**（旧路径只接受 K1，按原始 TEXT `id` 精确查询）；这些记录只能用 `/api/records/by-client-key/:clientKey` 访问（`WHERE client_key = ? AND user_id = ?`）。同一 UUID 在旧路径与 by-client-key 路径上的行为要有回归夹具：旧路径 404、by-client-key 命中。
  - 两个分支都命中不到 → 同一个 `404 {"error":"record_not_found"}`。**旧数字路径的删除门禁（可复算，不接受"占比"这种模糊说法）**：①发布满 **30 天**；②连续 **7 个完整 UTC 日**，每日满足 `旧数字路径的已鉴权 PATCH/DELETE 次数 / 全部已鉴权记录 PATCH/DELETE 次数 < 0.5%`；③任一日的分母为 0 或采样缺失 → **不删**（宁可多留）；④**B 上线时就必须开始采集**：对每次已鉴权的记录 PATCH/DELETE 记一条 `{ utc_date, method, path_branch: digits | client-key }` 到 `record_path_usage`（迁移 `0006_add_record_path_usage.sql`，保留 90 天，每日聚合后可删明细）；删除 PR 正文必须贴出这 7 天的原始分子/分母与复算命令（`wrangler d1 execute ... --command "<count SQL>"`），评审按命令重跑一遍能得同样数字才合并。
- 旧 `id` 路径**行为与旧版逐字段一致**（可改字段集合、`200` 响应体形状、`404` 文案），从生产夹具 `tests/worker/fixtures/records-legacy-update.{req,res}.json` 冻结；新字段 `clientKey/legacy/updatedAt` 只是附加。
- 两条路径共用同一份所有权校验与会话解析；`id` 路径**不改变**旧客户端看到的响应结构。
- 纳入 G1-records-local 门禁：旧 `id` 路径 3 例（改成功 / 非本人 404 / 重复删除 404）+ 新 `clientKey` 路径 4 例。

**`RecordBase` 的 `id` 字段**：与生产一致声明为 `string`（`records.id` 是 `text` 主键，非可选；旧客户端按字符串使用），并保留 `id` 在 `KeyedRecordDTO`/`LegacyRecordDTO` 中。

- 新增查询：`GET /api/records/by-client-key/:clientKey` —— `userId` **只从服务端会话解析**，忽略任何 query/body 中的用户标识；命中返回 `{ record: KeyedRecordDTO }`（**永不返回 legacy 行**）；**非本人与不存在都返回同一个 404 体** `{"error":"record_not_found"}`。

**RecordDTO 分两种，不可混用**：

- **`KeyedRecordDTO`**：`clientKey` 必为 UUID、`legacy` 恒 `false`。**详情接口只用它**；**列表接口也可含它**（云端已有关键的行）。
- **`LegacyRecordDTO`**：`clientKey: null`、`legacy: true`，只读展示；**只出现在列表接口**；不参与按键合并、不生成详情链接（列表项渲染为不可点）。
- 合并只处理 `KeyedRecordDTO`；`LegacyRecordDTO` 原样透传展示。

**列表接口契约（`GET /api/records`）**

| 项 | 定义 |
|---|---|
| 外层结构 | `{ "records": Array<KeyedRecordDTO \| LegacyRecordDTO>, "nextCursor": string \| null }` |
| 排序 | `createdAt DESC, id DESC`（`id` 为不可变行主键，用于打破同时间戳并列） |
| 分页 | 缺省 `limit=20`（与 `GET /api/feed` 一致）、上限 100；`nextCursor = base64url(JSON.stringify({ createdAt, id }))`，下一页按 `(createdAt, id)` 复合键继续（`createdAt < c OR (createdAt = c AND id < i)`）；**无更多时严格返回 `null`** |
| 并列用例 | 构造 3 条**同 `createdAt`** 的记录（含 1 条有键、1 条无键）跨页翻完，断言每行**恰好出现一次**、无重复无遗漏 |
| 未登录 | `401 {"error":"unauthenticated"}` |
| 空列表 | `200 {"records":[],"nextCursor":null}`（不是 404） |
| 旧客户端兼容 | 响应保留旧字段 `id/createdAt/mainHexagramId/...`；新增 `clientKey/legacy/updatedAt` 为附加字段，不得删除旧字段 |

**响应字段不再另列**：一律以 §1.2a 的「唯一字段契约」表 + `RecordBase` 为准（本处不重复定义，避免两套空值口径）。

**卦名不由接口返回**：前端用 `mainHexagramId` 查本地 `hexagrams.json` 解析名称（与现有页面一致），避免服务端维护双份文案。
**验收**：Worker 响应测试断言上表每个字段的存在性与类型（含 null 分支）；详情页夹具与该表逐字段对齐。

#### 1.2b 历史回填（可单独执行，不影响已上线功能）
- **前置检查（不执行 DDL）**：列 `records.client_key` 与唯一索引 `idx_records_user_client_key` 已存在（由 1.2-0 建立）；不存在则中止并报错，不在本步骤建列。
- **固定命名空间（写进脚本常量，不得改动）**：`NS = 6f1d2c9a-3b8e-5c47-9d21-0a4f5e6b7c81`；键 = `uuidv5(NS, 'records:' + row.id)`（`row.id` 为 D1 行主键的**原始字符串**：`007` 与 `7` 是两条不同记录、得到两个不同键，不转数字、不裁前导零）。
- **在哪里算**：SQL 里不算（D1/SQLite 无内置 uuid 函数）。由 `scripts/backfill-client-key.mjs` 用 `node:crypto` 的 `createHash('sha1')` 按 RFC 4122 §4.3 实现 v5（namespace 字节 + name 字节 → SHA-1 → 置版本位 5 与变体位），**与语言无关、可复现**；脚本自带 3 条黄金用例断言（固定 `(NS,name)` → 固定输出）防止实现漂移。
- **执行命令（远端）**：
  1. 取待回填行：`cd worker && npx wrangler d1 execute zhouyi-db --remote --json --command "SELECT id FROM records WHERE client_key IS NULL" > ../tmp/null-keys.json`
  2. 生成 SQL：`node scripts/backfill-client-key.mjs ../tmp/null-keys.json --out ../tmp/backfill.sql`
  3. 执行：`npx wrangler d1 execute zhouyi-db --remote --file ../tmp/backfill.sql`
  4. 本地版本把 `--remote` 换成 `--local`，其余相同。
- 生成的 SQL **必须用 TEXT 参数绑定 id，不做隐式数字转换**：脚本用 `wrangler d1 execute --json` 的逐行模式执行 `UPDATE records SET client_key = ?1 WHERE id = ?2 AND client_key IS NULL`（`?2` 传原始字符串）；`--file` 路径下则输出**正确转义的 SQL 字符串字面量**（`id = '007'`，不是 `id = 007`），并在脚本内对每个 id 断言「不含裸数字比较」。
- **夹具**：同时存在 `id='007'` 与 `id='7'` 时，两行各自拿到不同且可复现的 client_key；`id` 为字母数字混合（如 `a1b2`）时同样成功。
- 脚本幂等：第二次执行更新行数为 0。

#### 1.2c 回填核验（2.3a 的放量门禁）
- 断言四项全为 0/真：① `SELECT count(*) FROM records WHERE client_key IS NULL` = 0；② `SELECT count(*) FROM (SELECT user_id, client_key FROM records GROUP BY 1,2 HAVING count(*)>1)` = 0；③ 全部 `client_key` 匹配上面的 UUID 正则；④ **同秒同卦不同行主键**的两条记录各自能被 `GET /api/records/by-client-key/:clientKey` 打开（夹具构造）。
- 另加并发用例：10 个并发同键写入 → `SELECT count(*)` = 1。
- 只有 1.2a 上线 + 1.2b 完成 + 1.2c 全绿，才开放 §2.3a。

**验收**：单测 6 例（同键合并 / 仅本地 / 仅云端 / 同秒同卦不同键不合并 / legacy 行保留 / 旧客户端无键由服务端补）；D1 脚本连跑两次第二次更新 0 行（幂等）。
**历史回填工时**：单列，先 `SELECT count(*)`（本地 + 远端各一次）再估。

### 1.3 AI 可取消 + 请求代际
- **动作**：每次调用分配 `requestId`（递增整数）；回调闭包携带 id，只有 `id === currentId` 且未取消才更新正文/状态/缓存；`cancel()` 置 `currentId = null` + `abort()`；仅 `stop_reason=end_turn` 且六段齐全才写（**缓存写入门禁**；§5.4 的真网关冒烟只验连通与首段，不要求六段，二者不冲突） `aiInterpretation`。
- **验收**（`tests/lib/ai.test.ts` + `tests/components/ResultDisplay.test.tsx`，用可控 SSE 流）：七场景各一条用例——正常完成（`stop_reason=end_turn` 且六段齐全 → 写入 `aiInterpretation` 且缓存命中）、首字前取消、出字后取消、取消后立即重试、旧请求迟到（id 不匹配丢弃）、断流（保留已收正文但标记未完成）、缺段（不写缓存）；最终 `aiStatus === 'idle'` 且正文只来自最新请求。

**「六段齐全」的唯一判定契约（缓存门禁与冒烟共用同一个解析器，禁止各自数标题）**：

- 六段 id 与顺序**冻结**为：`overview` / `state` / `cause` / `trend` / `action` / `risk`，对应渲染标题 `## 卦象概要` / `## 当前状态` / `## 变化原因` / `## 后续趋势` / `## 行动建议` / `## 风险提醒`。
- 解析器 `parseReadingSections(text)`（新增在 `src/lib/readingSections.ts`，纯函数 + 单测）：按行扫描 `^## (.+)$` 切段，把标题按其**中文标题精确匹配**映射到上述 id；未知标题、重复 id、顺序不符、id 缺失都返回 `{ ok: false, problem, byId }`（**失败时也返回已解析出的有效段**，供冒烟使用）；每段正文 `trim()` 后为空也算缺失。
- **缓存写入门禁**：`sections.ok === true` 才写 `aiInterpretation`（`stop_reason=end_turn` 同时成立）。
- **真网关冒烟**：同一解析器，只断言 `sections.byId.overview.text.trim().length > 0`（不要求 ok），因为线上可能被预算截断。
- **夹具**（`tests/fixtures/reading-sections/`）：`complete.txt`（六段齐全）、`missing-risk.txt`、`reordered.txt`、`duplicate-state.txt`、`empty-action.txt`、`unknown-heading.txt`，以及**跨帧拆分样例** `split-across-frames.json`（把 `## 风险提醒` 切成两个 SSE text_delta，解析器必须仍识别为一段）——五个无效文本夹具（missing-risk / reordered / duplicate-state / empty-action / unknown-heading）断言 `ok === false` 且 `byId` 仍含可解析段；`complete.txt` 与「跨帧组装后」的 `split-across-frames.json` 都断言 `ok === true` 且六个 id 各出现一次。

### 1.4 首页异常隔离
- **动作**：今日卦境块包 `SectionErrorBoundary`，降级卡含「查六十四卦」链接。
- **验收**：注入 `getHexagramById` 抛错后，用 RTL 逐个断言三条：①`main` 元素存在且 `toBeVisible()`；②降级卡（`data-testid="today-fallback"`）`toBeVisible()`；③页面上 `getByRole('link', { name: '查六十四卦' })` 与指向 `/divination` 的链接均 `toBeVisible()`。禁止只写「无整页白屏」这种无法断言的表述。

### 1.5 演示代理限流
- **动作**：per-IP 双窗口（分钟 3 / UTC 日 30）。计数落在**新表** `ai_quota`（一行 = 一个 IP 的一个 UTC 日，同时持有日计数与分钟计数），迁移 `0005_add_ai_quota.sql`（与 `0004` 同批执行，`0004` 先）：

  ```sql
  CREATE TABLE IF NOT EXISTS ai_quota (
    key          TEXT PRIMARY KEY,   -- <ip>:<UTC yyyy-mm-dd>
    day_count    INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL,   -- 次日 00:00Z（epoch 秒）
    minute_epoch INTEGER NOT NULL,   -- 当前分钟（epoch 分钟）
    minute_count INTEGER NOT NULL
  );
  ```

  **唯一允许的写入方式：单条顶层 UPSERT，一次写两个窗口**（不得拆成"先扣分钟、再扣日、失败补偿"的多步写法）：

  ```sql
  INSERT INTO ai_quota (key, day_count, expires_at, minute_epoch, minute_count)
  VALUES (?key, 1, ?dayExp, ?minuteEpoch, 1)
  ON CONFLICT(key) DO UPDATE SET
    day_count    = day_count + 1,
    expires_at   = excluded.expires_at,
    minute_count = CASE WHEN minute_epoch = excluded.minute_epoch THEN minute_count + 1 ELSE 1 END,
    minute_epoch = excluded.minute_epoch
  WHERE day_count < ?dayLimit
    AND (minute_epoch <> excluded.minute_epoch OR minute_count < ?minuteLimit)
  RETURNING day_count, minute_epoch, minute_count;
  ```

  - 返回 1 行 = **放行**，且两窗同时 +1；返回 0 行 = **拒绝**，且两窗都不变（`WHERE` 不满足时 SQLite 不写这一行）。
  - **超限归因**（0 行时）：同一请求内对同一行做一次只读 `SELECT day_count, minute_epoch, minute_count`。`minute_epoch = ?minuteEpoch AND minute_count >= ?minuteLimit` → 归因 `minute`；否则归因 `day`。**两窗同时满时固定归因 `minute`**（优先级写死，避免不同实现给出不同 `X-AI-Quota-Window`）。
  - `Retry-After`（秒，向上取整）取**所有已满窗口中最晚**的重置时间：`minute` 满 → 到下一分钟整；`day` 满 → 到 `expires_at`；两窗同满 → 取两者中较晚者（保证客户端不会过早重试）。
  - 单条 SQL 本身原子：抛错 → 两窗都不变，按 `storage-error` 503（不转发、不计数）。
  - 清理：每 N 次写入顺手 `DELETE FROM ai_quota WHERE expires_at < now LIMIT 50`。
  - **必须在真实本地 D1 上验到的四种结果**（缺一不得发布 1.5）：
    1. 分钟超限（第 4 次/分钟）→ 429、`X-AI-Quota-Window: minute`，且该行 `day_count` 与请求前相同；
    2. 日超限（第 31 次/日、分钟已滚动）→ 429、`X-AI-Quota-Window: day`，且 `minute_count` 与请求前相同；
    3. 并发 10 → 恰好 3 个 200 + 7 个 429，结束后 `day_count = 3`；
    4. 注入写失败（mock D1 抛错）→ 503，且该行四个数值与请求前逐字段相同（读前读后快照比对）。
  - 发布顺序：`0005` 与 `0004` 同批迁移完成后，1.5 的代码才允许发布（否则表不存在 → 全部 503）。

- **口径**：IP 取 `CF-Connecting-IP`（缺失取 `unknown` 共享桶）；只计「转发到上游的请求」；`429` 不计入日窗口。
- **四种运行模式（同一张表是唯一的处置口径；`X-AI-Quota-Mode` 头回显当前模式，日志同名）**：

| 模式 | 进入条件 | 计数后端与额度 | HTTP 行为 | 恢复条件 | 候选构建断言（G1-proxy） |
|---|---|---|---|---|---|
| `normal`（计数落在**新表** `ai_quota`，**前提：`0005` 已应用且验表通过**；`ai_usage` 不参与本功能） | 绑定存在且 D1 健康 | D1 双窗口：分钟 3 / UTC 日 30 | 额度内 200；超限 429 + `Retry-After` | — | 并发 10 → 3×200 + 7×429；`X-AI-Quota-Mode: normal` |
| `degraded-day` | 开工门禁发现**无 D1 绑定**或**无迁移权限**（发布前决策，非运行时） | 仅进程内日窗口（30/UTC 日，隔离实例下按实例计数，可能放宽） | 额度内 200；超限 429 | 绑定/权限补齐后重新部署 | 配置模拟缺绑定时返回 200 且 `X-AI-Quota-Mode: degraded-day`；文档记录「额度可能放宽」风险 |
| `degraded-min` | 运行时 **业务写入**（两条 UPSERT）的 p99 连续 5 分钟 > 800ms（**触发用写、恢复用读探针**，两者不矛盾） | 业务计数只用进程内分钟窗口（3/分钟），日额度暂停 | 额度内 200；超限 429 | **恢复判定由独立探针负责**（与业务计数分离）：探针每 30s 对 D1 执行一次**只读** `SELECT length('probe')` 并量测往返延迟（**不写任何表，因此不需要新迁移**）；连续 10 分钟且 ≥20 次样本、p99 < 300ms 才回 `normal`；样本不足则保持 `degraded-min` | 注入慢 D1 → 200 且 `X-AI-Quota-Mode: degraded-min`；恢复后回 `normal` |
| `storage-error` | 运行时 D1 抛错（非超时） | 不计数 | **503** `{"error":"quota-storage-unavailable"}`；**仍保留 `X-AI-Mode` 头** | 下一次请求 D1 成功即回 `normal`（无状态切换） | 注入 `D1` 抛错 → 503 + 两枚头；前端展示「服务繁忙」且已缓存正文仍可读 |

- **验收**：可控时钟测试窗口滚动；10 并发仅 3 个 200（其余 429）；四种模式各一条集成测试断言状态码 + `X-AI-Quota-Mode` + `X-AI-Mode`。

### 1.6 SMS 服务端关停
- **动作**：`POST /api/auth/sms/send|verify` 固定返回 `410 {error:'sms-retired'}`；`GET /api/auth/me` 不变。
- **验收**：两端点 410；`/api/auth/me` 返回 `{userId, mode:'guest'}`；前端无**可达**调用（路由表与组件树扫描，不做字符串零命中要求）。

### 1.7 撤朱砂（独立发布批，先于结果页合并）

> **现状（2026-12-06 用户拍板，已落地；本节动作与验收暂不执行）**：决定「暂时只保留青岚一套，其余两套代码保留不删」。已改 5 处：`src/lib/appearance.ts` 新增 `FROZEN_APPEARANCE = 'qinglan'`；`src/main.tsx` 启动时把 `getAppearance()` 回写为青岚；`index.html` 首帧预绘脚本固定 `qinglan`；`src/components/layout/Header.tsx` 与 `src/pages/Settings.tsx` 的皮肤入口用 `{false && …}` 隐藏。朱砂与夜航的组件、CSS、`registry.ts` 条目与 4 个外观测试**均未删除**，因此本节「设置页 2 个选项」「源引用为 0」「模块图无 zhusha」三条验收**当前不成立**，1.7 视为**被冻结替代**。恢复三套：把 `FROZEN_APPEARANCE` 改回 `null` 并去掉上述三处引用即可。冻结期副作用：多外观验收脚本（`acceptance-appearances.mjs`、`appearance-journey.mjs`、`appearance-smoke.mjs`、`contrast-appearances.mjs`、`shared-appearances-probe.mjs`、`zoom-real-200.mjs`、`shot-clip.mjs`）跑不通。

- **动作**：`registry.ts` 里青岚 + 夜航为 `status:"active"`；朱砂条目保留但改为 `status:"deprecated"`（保留原因是它的 CSS 文件在 3.2 的**第一个 PR（朱砂文件删除）**里才删；该 PR 同时移除 `registry.ts` 里的朱砂条目，二者必须同一个 PR）；读到 `appearance === 'zhusha'` 时回退青岚；首帧预绘脚本同一回退；不重构朱砂 DOM，直接不再引用。
- **验收**：①设置页 2 个选项；②**源引用**：`grep -rn "appearances/zhusha" src/` 为 0（唯一可信的"有无引用"证据）；③**构建产物（模块级，不看 chunk 猜名字）**：`vite.config.ts` 的 `build.rollupOptions.output.manualChunks` 行走固定不动，另加一个 `scripts/emit-module-graph.mjs`（rollup `generateBundle` 钩子）导出 `dist/.vite/module-graph.json`：每条记录 `{ chunk, moduleIds[], cssModules[] }`。`scripts/check-bundles.mjs` 断言 **任一 chunk 的 `moduleIds` 与 `cssModules` 都不含 `src/**/appearances/zhusha/**` 与朱砂样式文件**（manifest 的 `css[]` 只作交叉核对）；**反例**：故意把 `ZhushaResult` 与 `zhusha.css` 引入共享入口 → 该脚本必须失败（写入 `tests/build/fixtures/zhusha-leak/`）；`grep "zhusha" dist/assets/*.css` 仅作补充信号，不单独作为通过条件；④首帧断言：预置 `localStorage['zhouyi:settings'] = {"appearance":"zhusha"}`，CDP 采集首次绘制帧，断言 `documentElement.dataset.appearance === 'qinglan'` 且 `getComputedStyle(document.body).backgroundColor` 等于青岚 `--bg` 令牌解析值（脚本 `scripts/check-first-paint.mjs`）。

**朱砂退役清单（1.7 负责人登记，删除发生在后续独立 PR）**

| 类别 | 具体对象 | 归属/负责人 | 删除前置条件（全部满足才删） |
|---|---|---|---|
| 视图组件 | `src/components/appearances/zhusha/*`（`ResultZhusha.tsx`、`DivinationZhusha.tsx`、`HomeZhusha.tsx` 及同目录文件） | 1.7 负责人 | 源引用为 0 + `dist/.vite/module-graph.json` 中无该目录模块（§1.7 的 `check-bundles.mjs`）+ 首帧回退测试通过 |
| 皮肤样式 | `src/styles/appearances/zhusha.css` 等朱砂专属 CSS | 同上 | 构建产物无引用 + 视觉基线中朱砂页已从交付基线移除 |
| 令牌/主题 | `data-appearance="zhusha"` 相关令牌与选择器 | 同上 | 设置迁移读回退测试通过（旧值 `zhusha` → `qinglan`） |
| 夹具 | 朱砂截图夹具、`docs/mockups/2026-12-01-baseline/zhusha-*` | 同上 | **当前基线不含朱砂截图**（44 张均为 `appearance=qinglan`）；冻结期内不再补采 |
| **保留** | 旧设置值迁移夹具（`{"appearance":"zhusha"}` → qinglan 的首帧用例） | 同上 | **不删**，长期保留 |

删除时机：1.7 发布后**单独一个 PR** 只做删除（不夹带功能改动），PR 描述附上表四项检查输出。

---

## 批次 2｜结构收敛（5–8 人日，仅两套皮肤）

### 2.1 结果页一套 DOM（夜航 → 青岚）
- **职责固化（写进组件注释与 `docs/plans/` 一页说明）**：
  - `ResultViewCore` 持有：语义 DOM 结构、内容顺序、交互行为（按钮语义、禁用态、焦点顺序）、所有跨皮肤共享的类名（`result-*`）。
  - 皮肤适配器只提供：令牌（颜色/圆角/阴影/字体）、主视觉 slot（卦画装饰）、以及**白名单内的文案差异**（如拿到 null 时的空态句子）；**不得新增结构层或改变顺序**。
  - 跨皮肤重复选择器统一迁入 `src/styles/result-shared.css`；皮肤 CSS 只允许覆写令牌变量，不允许再写 `result-*` 结构规则。
- **顺序**：先在夜航验证 props，再迁青岚；删青岚重复卦象卡与面包屑分叉；顺带清 SMS 前端残留。
- **适配器白名单（穷举，超出即违约）**：
  | 允许项 | 具体内容 | 上限 |
  |---|---|---|
  | 令牌（自定义属性） | `--bg`、`--surface`、`--text`、`--muted`、`--accent`、`--accent-contrast`、`--line`、`--radius-*`、`--shadow-*`、`--space-*`、`--font-*` | 仅这些名字，不得新增结构类 |
  | 视觉插槽 | `slot="hexagram-art"`（卦画装饰）、`slot="seal"`（印章）、`slot="header-art"` | 3 个，位置由 Core 决定 |
  | 文案差异 | 仅「空态句子」「按钮副标题」两处，逐条登记在 `docs/plans/appearance-copy-diff.md` | 2 条/皮肤 |
  | 图标 | 通过 `slot` 传入的 SVG，不得替换交互图标语义 | — |

- **边界门禁（CSS AST 检查，不是字符串 grep；按登记表分流，新增皮肤零改代码）**：`tests/styles/appearance-boundary.test.ts` 先从 `src/appearances/registry.ts` 读登记表（每项 `{ id, cssPrefix, slotRootPrefix, tokensFile, slotsFile }`），再对 `src/styles/appearances/**/*.css` **递归遍历所有规则（含 `@media`/`@supports`/嵌套）**，按**文件归属**分流断言；**未登记在表里的样式文件一律拒绝**（文件名不在任何登记项的 `tokensFile`/`slotsFile` 中 → 失败）：
  1. **令牌文件（`tokensFile`）**：每条规则只允许声明自定义属性赋值（`prop.startsWith('--')` 且值属于白名单令牌）；出现任何普通布局/视觉声明（`display`、`grid-*`、`flex*`、`padding`、`margin`、`gap`、`position`、`inset`、`width`、`height`、`font-*`、`color`、`background*`、`border*`、`box-shadow`、`border-radius`、`z-index`）→ 测试失败并打印文件:行号。
  2. 选择器不得出现共享结构类（`result-`、`app-`、`page-`），只允许 `[data-appearance="…"]` 与该皮肤登记项里的 `cssPrefix`（`yh-`/`ql-`/`fx-` 均由登记表给出，不写死）。
  2.5 **皮肤登记表是唯一扩展点**：`src/appearances/registry.ts` 每套皮肤登记 `{ id, cssPrefix, slotRootPrefix, tokensFile, slotsFile, status: "active"|"deprecated" }`；`deprecated` 条目（朱砂在删除 PR 前）**允许文件存在**，但必须在 §1.7 退役清单里，且不参与首帧/截图断言——这样门禁与"先撤入口、后删文件"两阶段不冲突；CSS AST 门禁与快照命名都读这份登记，新增皮肤只新增登记项 + 夹具，不改通用判定逻辑。
  3. **插槽文件（`slotsFile`）**：**每条选择器按逗号分支拆开、逐分支用 AST 校验**，匹配目标只能是「该皮肤的 `slotRootPrefix` 根」或其后代（首段必须匹配登记项里的 `slotRootPrefix`，而不是写死 `.yh-slot-*`/`.ql-slot-*`）；任一分支出现从 `html`/`body`/`main`/共享结构类起头、或无法静态证明范围的 `:has()`/函数式选择器 → 失败（默认拒绝）。**`+` / `~` 一律禁止**（兄弟组合器无法静态证明右侧仍在同一插槽内），故 `.yh-slot-seal + main` 必然报错。该文件允许布局声明。
  4. **反例（必须报错）**：`bad-skin-layout.css`（令牌文件里写 `display:grid` + `.result-title{...}`）、`bad-slot-escape.css`（`.yh-slot-seal + main { padding: 0 }`）、`bad-slot-escape-list.css`（`.yh-slot-seal, main { padding: 0 }` —— 逗号第二分支逃逸）、`bad-unregistered.css`（未登记文件）。
  5. **正例（新增皮肤零改代码）**：新增一个仅供测试的登记项（如 `{ id:'fixture', cssPrefix:'fx-', slotRootPrefix:'.fx-slot-' }` + 两个合规文件），断言门禁**通过**——证明扩展只需登记，不改判定逻辑。

- **验收（DOM + 计算样式断言）**：两套 × 3 视口下断言 ①标题序列为 `['h1','h2','h3']` 且文本一致；②主按钮 `getBoundingClientRect().height` 集合唯一；③动作顺序数组相等；④Tab 焦点顺序数组相等。CSS 行数下降仅作观察项。

### 2.2 导航收敛
- **动作**：主导航 5 → 3（图鉴 / 起卦 / 卦册），设置与外观合并到右上角入口；`/hexagram/*`→图鉴、`/result/*`→起卦、`/records/*`→卦册；`aria-current="page"`；移动端 3 项横条。
- **验收**：DOM 断言每个一级区页面 `[aria-current="page"]` 文本匹配；390 宽三个标签 `scrollWidth <= clientWidth`；`/settings` 可达。

### 2.3a 记录详情路由（等 1.2a + 1.2c）
- **动作**：`/records/:clientKey`，参数必须匹配 §1.2 的 UUID 正则，否则回列表 + toast（不发请求）；查找顺序：当前身份分区本地索引 → `GET /api/records/by-client-key/:clientKey`（会话身份）→ 都未命中回列表 + toast。旧 `/records/:id`（非 UUID）同样回列表 + toast，不做静默重定向。
- **本地记录分区（必须实现，否则会串号）**：本地索引键 `zhouyi:records:<scopeKey>`，`scopeKey` = 会话 `userId`，无会话时为 `guest`；详情只查当前分区的本地索引，**不跨分区回退**；登录/登出/换号时清空内存中的记录索引并重读当前分区。
- **验收**（Playwright，固定夹具）：
  1. 夹具建一条**仅云端**记录 `clientKey=K` → 直达 `/records/K` → **刷新** → 断言 URL 仍为 `/records/K`、页面标题等于夹具卦名、正文含夹具问题文本；控制台无报错。
  2. `K` 改为不存在的 UUID → 断言落在 `/records` 且出现 toast 文案「记录不存在」。
  3. 用他人会话访问 `K`（或直接打到 `GET /api/records/by-client-key/:clientKey`）→ 断言响应 `404 record_not_found`，页面回列表 + 同一 toast（与「不存在」文案完全一致）。
  4. 非法参数 `/records/abc` → 断言**零请求**（network 列表无 `/api/records/`）。
  5. **跨会话隔离**：在 A 会话写入并缓存一条（其 `K` 已知）→ 切到 B 会话（新 guest 或另一账号）→ 直达 `/records/K` → 断言页面**落在列表页且弹 toast「记录不存在」（与 §1.2a 的 404 统一文案——服务端对"非本人"与"不存在"返回同一体，前端也只用这一句，**不出现"不在当前会话"的变体**）**（不使用"或空态"这种二义表述），并断言 `Storage.prototype.getItem` 未被以 `zhouyi:records:<A 的 scopeKey>` 调用（spy 计数为 0）。

### 2.3b 社区详情路由（等 1.1）
- **前置**：1.1 的撤回过滤已上线，且「撤回后直访返回 404」集成测试通过。
- **动作**：`/feed/:id`；列表项 `<Link>` 并保留滚动位。
- **验收**（Playwright，固定夹具）：
  1. 未登录直达 `/feed/:id` → 断言标题与正文渲染，无跳登录。
  2. 已撤回 id 与不存在 id → 均断言 `404` 空态文案「内容不存在或已撤回」。
  3. 滚动位：列表在 `.codex-scroll`（记录实际容器类名）滚动到 800px → 点第 N 条进详情 → 返回 → 等列表首屏渲染完成（`expect(selector).toBeVisible()` 后 `requestAnimationFrame` 两帧）→ 断言同一容器 `scrollTop` 与进入前差值 `≤ 1`。

### 2.4 布局基座统一
- **动作**：所有页统一 `studio-page`；正文 16px/1.75；13px/12px 仅元信息。
- **验收（通过条件只有两条，均在发布前可执行）**：
  1. **计算值断言**：脚本对**全部 11 条路由中的 9 个内容页**（排除两个工件页）断言 `containerWidth`、`paddingLeft`、首个标题 `marginTop` 三者计算值一致（容差 0px），且正文 `fontSize=16px`、`lineHeight` 比值 1.75（±0.01）。
  2. **像素回归**：按 §0.8 统一规则执行——`before/` 取变更前提交同环境截图，`after/` 与之比对，未登记区域差异 = 0；登记差异只能来自 `allowlist.json`。
  3. **人工视觉确认（不作门禁）**：与批次 0 存档基线并排对照，结论（正常/需修）记入 `docs/mockups/2026-12-01-baseline/review-log.md`。

---

## 批次 3｜视觉统一与瘦身（初估，2.1 完成后重估）

### 3.1 令牌补全
- **动作**：`--radius-xs/sm/md`、`--shadow-card/lift`、`--space-1..8`；替换 `Seal.tsx:76`、`EmptyScroll.tsx` 6 处、`MiniYaoStack.tsx:13` 硬编码色。
- **验收**：`grep -rn "#1A1A1A\|#9b2c2c\|rgba(26,26,26" src/components/appearances/` 为 0；深色皮肤下三处对比度 ≥ 4.5:1（脚本计算，非目测）。

### 3.2 遗留 CSS 清理（逐选择器台账，分两类判定）

`docs/plans/css-cleanup-ledger.md` 每行：类型 / 选择器 / 文件 / 适用路由与状态 / 共享替代规则或保留方 / 删除前置 / 状态。

**台账分两类，门禁不同（不混用）**：

| 类型 | 定义 | 删除门禁 |
|---|---|---|
| **废弃选择器** | 对应 DOM 已不存在（组件删了/类名改了） | ① 静态引用为 0（含模板字符串/条件拼接的类名生成点逐一列出）；② 目标路由在空/加载/错误/成功四态下 `document.querySelectorAll(sel).length === 0`（Playwright 断言）；③ 删除后像素 diff 在允许清单内 |
| **重复声明** | 类名仍在用，只是同一规则被两个文件重复写（如 `.result-hexagram__seal` @ `result.css` vs `yehang.css:1175`） | ① 指出保留方唯一位置（写进台账）；② **允许类名继续被引用**，但必须断言删除前后两套皮肤在目标路由/状态的 `getComputedStyle` 关键属性逐项相等（颜色/圆角/间距/字号）；③ 像素 diff 在允许清单内 |

**示例行情**：`.divination-form__row` @ `divination.css` → 废弃选择器；`.result-hexagram__seal` → 重复声明；`home.css` 未命中的 900+ 行 → 逐条按类型登记，禁止整文件删除。

**验收**：①台账每行状态为「已删 / 保留(理由+触发条件)」且无「待定」；②两类门禁分别可复跑（脚本名写进台账）；③**像素回归按 §0.8**：每删一批后与变更前提交同环境截图比对，未登记区域差异 = 0；④批次 0 存档基线的对照结论只记入 `review-log.md`，不作门禁。

### 3.3 设计工件隔离
- **动作**：`/design-preview`、`/yao-design-compare` 仅 `import.meta.env.DEV` 注册。
- **验收**：生产构建产物 `dist/.vite/module-graph.json` 里 `DesignGallery`/`design-gallery.css` 的模块 ID 不出现在任何生产 chunk 中（`grep -c` 只作补充）；直开路径渲染 NotFound 组件（断言含「页面不存在」文案），不依赖 HTTP 404。

---

## 4. 顺序、依赖与门禁

```
批次 0 ──▶ 门禁 G0（只含基线可执行项：迁移兼容 / 命令可用 / 数据保留）
   │       （产品决策见 §4 末「逐任务门禁 G0-D」，不设全局门禁）
   │
   ├─▶ 批次 1 开工（G0 通过即可开工，**不需任何生产演练**）
   │       └─ 每个任务实现后 → 候选构建门禁 G1-N（本地跑绿）→ 才允许首次生产变更
   │
    │     G1-records-guard ──▶ 发布候选 **A**（records 停写开关 + `record_not_found` 契约，无新列）──▶ 生产验证「开关 0 → 503 / 读 200 / 开关 1 → 201」
    │     ──▶ 抢锁 ──▶ 发布候选 **A-feed**（= A + 社区软删过滤 + `FEED_WRITE_ENABLED`）──▶ D2-records（记录停写）+ D2-feed（社区停写 + 撤回可见性）
    │     ──▶ 远端 `0004` → `0005` → `0006`（同批、按序）──▶ P-records-post-migration（在 A-feed 上读写冒烟）
    │     ──▶ 发布候选 **B**（1.2a 含 clientKey）──▶ D1（A-feed ↔ B 回退）+ D4（回退后撤回帖仍不可见）──▶ B 正式切流（按 §0.6 三节点：上传 / 试切 / 正式切流）
    │
    │     （`G1-records-local` 是**独立支线**：本地跑绿后只汇入「发布候选 B」，与 `0004` 之间没有边。）
    ├─▶ 演练前置：D3 + D1′（A 自身回退）在 `0004` **前**；D2-records / D2-feed 在 `0004` 前（在 A-feed 上）；D1 / D4 在 **B 正式切流前**
   ├─▶ 迁移编号链：0003（feed 软删列）──▶ 1.2-0（0004 加列+唯一索引）──▶ 旧 Worker 读写冒烟 ──▶ 1.2a
   ├─▶ 1.0 Schema ──▶ 1.1 发布确认与撤回（迁移→Worker→Pages→开开关）
   ├─▶ 1.2a 兼容写入 ──▶ 1.2b 回填 ──▶ 1.2c 核验 ──▶ 门禁 G2a（放量 2.3a）
   ├─▶ 1.3 代际 ──▶ 1.5 限流（同一文件 src/lib/ai.ts，先 1.3 后 1.5，同一人串行）
   ├─▶ 1.4 首页隔离（独立文件，可并行）
   ├─▶ 1.6 SMS 服务端（独立，可并行）
   ├─▶ 1.7 撤朱砂（独立发布）──┐
   ├─▶ 1.3 合并并释放 Result*.tsx ┴─▶ 2.1 合并结果页 ──▶ 3.1 令牌 ──▶ 3.2 清 CSS
                                                  │
                      2.2 导航（并行） 2.3a（门禁 G2a） 2.3b（等 1.1） 2.4（并行）
```

**并发写冲突规则（必须遵守，否则按事故处理）**

| 文件 / 目录 | 唯一写入者（按顺序） | 何时释放占用 | 在此期间可并行的任务 |
|---|---|---|---|
| `src/components/appearances/*/Result*.tsx` | 1.1 → 1.2 → 1.3（同一 PR 序列，同一人） | 1.3 合并后释放 | 1.4、1.6、1.7 不动该文件，可并行 |
| `src/components/appearances/*/Result*.tsx`（撤朱砂后） | 2.1 单人独占（先夜航后青岚）；**开工前提：1.7 已发布且 1.3 已释放本行** | 2.1 合并后释放 | 2.2、2.3a、2.3b、2.4 不写该目录，可并行 |
| `src/appearances/registry.ts` | 1.7 创建 → 2.1 追加/修改登记项 → 3.2 删除朱砂条目（各自 PR 首行声明） | 3.2 合并后释放 | 其余任务只读 |
| `src/lib/ai.ts` | 1.3 → 1.5（同一人串行） | 1.5 合并后释放 | 1.4、1.6 可并行 |
| `src/components/sections/ResultDisplay.tsx` | 1.3 独占（1.1 只改 `PublishConfirm.tsx`，不改此文件） | 1.3 合并后释放 | 1.1 在 1.3 之前完成，避免冲突 |
| `worker/src/routes/feed.ts` | 1.0（schema 常量）→ 1.1（路由与开关） | 1.1 发布后释放 | 1.2 只碰 `records.ts`，可并行 |
| `worker/src/routes/records.ts` | 1.2a → 1.2b（脚本）、2.3a 前端不改它 | 1.2c 全绿后释放 | 1.1、1.3 可并行 |
| `worker/src/db/migrations/*.sql` | 同一时间只允许一个迁移在飞，编号连续（`0003` → `0004`） | 迁移应用后 | 其余任务不得新增迁移 |
| `src/styles/appearances/*.css` | 2.1 独占；3.2 在 2.1 合并后独占 | 各自合并后 | 3.1 先改 `global.css` 令牌，可与 2.1 并行 |

**「串行」的可判定含义**：上表任一行未释放时，下一个写入者不得开分支改同一文件；PR 描述第一行必须写「本 PR 只改：<文件清单>」，与上表不符即打回。

**产品决策门禁 G0-D 是「逐任务门禁」，不是全局门禁**：只在某个任务开工/合并前，检查**阻塞该任务**的那一行决策是否已定；未定时只允许做该行「未决时允许做的事」。`1.2a` 不受「回填时机」阻塞（回填只在 1.2b 发生）。

| 决策（§6 行） | 阻塞的任务 | 未决时允许做的事 |
|---|---|---|
| 首页主 CTA | 2.2 导航排序 | 只做 DOM/aria 断言，不动顺序 |
| 朱砂皮肤留/撤 | 1.7、2.1 | 只做 `ResultViewCore` 设计（不落盘迁移） |
| 社区写入保留/暂停 | 1.0、1.1 | 起草 Schema 草稿，不合并 |
| SMS 停用/隐藏 | 1.6 | 无（1.6 整体待命） |
| 回填时机 | 1.2b、2.3a | 1.2a 可先发（不依赖回填） |

决策记录写在 `docs/plans/decisions.md`：决策项 / 日期 / 决策人 / 选定项 / 若不选倾向方案的调整（范围与验收随之更新）。

## 5. 每批出口条件

1. `npx vitest run tests` 全绿（基线 56 files / 536 tests）。
2. `npm run typecheck` 0 错误；`npm run build` 成功。
3. 改 Worker：`cd worker && npm run build` + `npm test` 通过；改 D1：本地 + 远端各跑一次迁移，且重跑幂等。
4. 真网关调用只用于 AI 相关批的冒烟：只断言 `X-AI-Model`、**首段非空**、`stop_reason=end_turn`（线上模型可能因预算截断，"六段齐全"只在 §1.3 的确定性流测试里断言）；不作视觉/结构批的阻断项。
5. 视觉批：**统一执行 §0.8**（门禁基线 = 同环境 parent commit 截图；未登记区域差异 = 0）；批次 0 存档与发布后截图只用于诊断，不参与放行判定。
6. 每批发布后 24h 内回看 Worker 5xx 比例与发布成功率（有则记录到批次日志）。

## 6. 待决策（需产品拍板）

| 决策 | 选项 | 倾向 | 阻塞谁 |
|---|---|---|---|
| 首页主 CTA | 查六十四卦 / 三数起卦 | 查六十四卦 | 2.2（导航排序） |
| 朱砂皮肤 | 撤 / 留 / 冻结为单外观 | **冻结为单外观（2026-12-06 已落地）**：只保留青岚，朱砂与夜航代码保留不删，1.7 暂不执行 | 2.1 只迁青岚一套 |
| 社区写入 | 保留 + 确认层 / 暂停 | 保留 + 确认层 | 1.0 / 1.1 范围 |
| SMS | 停用 / 隐藏 | 停用（1.6） | Worker 端点范围 |
| 历史记录 `client_key` 回填 | 上线前做完 / 上线后批处理 | **上线前做完**（2.3a 的前置） | 1.2b / 2.3a 何时可发 |

## 7. 工时（人日，含自测，不含评审往返）

| 批次 | 编码 | 联调 | 发布演练 | 合计 |
|---|---|---|---|---|
| 0（含 0.4 手册与演练） | 0.5 | — | 0.5–1 | 1–1.5 |
| 1（不含回填） | 4–6 | 1.5–3 | 0.5–1 | 6–10 |
| 1.7 撤朱砂 | 0.5 | — | 0.5 | 1 |
| 2（两套皮肤） | 3–5 | 1.5–2 | 0.5–1 | 5–8 |
| 3 | 2–3 | 0.5 | 0.5 | 3–4.5 |
| 历史回填 | 单列，查条数后估 | — | — | — |

## 8. 失败面清单（提前想好，不等到出事）

| 失败 | 症状 | 预设动作 |
|---|---|---|
| D1 迁移在远端失败 | Worker 500 `no such column` | 停止发布；迁移失败统一按 §0.10 处置（不拆句重试、不撤列、不清数据）；记录到手册 |
| 旧客户端撞上 400 `unknown_field` | 发布失败率上升 | 前端提示"请刷新页面后再发布"（旧 bundle 属预期）；**不回滚 Pages、不关开关**——Worker 侧拒绝未知字段是安全边界，回滚 Pages 也不能让旧 bundle 通过校验 |
| `client_key` 唯一索引冲突 | 写入 500 `UNIQUE constraint failed` | **保留唯一约束，不降级先查后插**：正常重试走原子 `ON CONFLICT ... RETURNING`（返回已有行）；历史冲突按云端行主键修正后重跑回填；2.3a 暂停放量直到 1.2c 全绿 |
| 回滚到旧 Worker 后软删失效 | 已撤回帖子重新出现在列表/直访 | **设最低回退版本**：1.1 发布时先发「含 `deleted_at` 过滤」的 Worker，只有当它同时满足 §0 的 `pagesDependsOn` 与 `compatibleSchema` 两条才登记为 `minRollbackId`（否则继续向前找，直到找到合格版本；找不到则按 §0 改走「关闭对应写开关」而不是回退）；演练：撤回一条 → 回滚到 `minRollbackId` → 断言列表不含该帖、`/api/feed/:id` 返回 404 |
| 限流 D1 写放大 | p99 上升 | 切到 `degraded-min`（仅进程内分钟窗口，日额度暂停），响应头 `X-AI-Quota-Mode: degraded-min`，处置与恢复见 §1.5 模式表 |
| 撤朱砂后用户反馈"皮肤没了" | 设置页少一项 | 文案说明「朱砂已合并进青岚」，不恢复 |
