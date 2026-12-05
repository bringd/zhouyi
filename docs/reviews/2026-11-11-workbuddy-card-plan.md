> Codex 交付说明：以下方案正文由真实 WorkBuddy 会话生成。原写入因桥接权限字段兼容问题被拦截；Codex 从本次会话中唯一目标 Write 请求收取并保存原文。仅完成方案调查，尚未改生产源码或运行实现验收。

# 收藏完整解读与下载趣味卦卡 · 最小实施方案

日期：2026-11-11。执行方：WorkBuddy。状态：**方案稿，待 Codex 审查，未改任何生产源码**。

调查范围：`docs/mockups/2026-10-27-card-modes/`（第三稿）、`src/components/sections/ResultDisplay.tsx`、`src/lib/imageGen.ts`、`src/lib/records.ts`、`src/lib/storage.ts`、`src/lib/feed.ts`、`src/pages/Records.tsx`、三套外观 `src/components/appearances/{zhusha,yehang,qinglan}/Result*.tsx`、`src/components/appearances/shared/types.ts`、`src/types/record.ts`、`worker/src/routes/records.ts`、相关测试（`tests/lib/imageGen.test.ts`、`tests/lib/records.test.ts`、`tests/components/ResultDisplay.test.tsx`、`tests/pages/Records.test.tsx`、`tests/lib/recordMerger.test.ts`）。

---

## 1. 现状数据流与缺口

### 1.1 收藏（保存完整卦例）

数据流（已存在）：

1. 起卦时 `DivinationForm` 把完整 `UserRecord`（含 `question`、`numbers`、`mainHexagramId`、`movingLine`、`changedHexagramId`、`aiInterpretation`、`userNote`，见 `src/types/record.ts`）写入 localStorage（`src/lib/storage.ts` `saveRecord`）。
2. 结果页 `ResultDisplay.tsx` 持有该 record；「收藏到云端卦册」按钮 → `handleSaveToRecords`（`src/components/sections/ResultDisplay.tsx:196-220`）→ `saveCloudRecord`（`src/lib/records.ts:219-231`）→ `POST /api/records`。
3. Worker `worker/src/routes/records.ts` 用 zod 校验（`aiInterpretation` max 10 000、`userNote` max 2 000）后**原样入库**，无改写、无截断。
4. 三套外观（`ResultZhusha.tsx` / `ResultYehang.tsx` / `ResultQinglan.tsx`）按 `savedCloudId` / `saveRecordBusy` 渲染「收藏中 / 已收藏 / 收藏到云端卦册」。

卦册回看（已存在）：`src/pages/Records.tsx` 列表封面含卦名、动爻、问题摘要、备注、来源徽标、时间（`RecordRow`，Records.tsx:250-318）；详情 `RecordDetail`（Records.tsx:322-477）**完整展示** `aiInterpretation`（`whitespace-pre-wrap`，不截断）+ 卦辞 + 备注编辑。

**缺口：**

- G1 收藏状态只在内存：页面刷新后结果页不知道已收藏过，可再次收藏，Worker POST 每次都是 INSERT 新行（无幂等），产生重复记录。无「重复操作」的正确呈现。
- G2 详情页缺样稿要求的展示层：无「回看重点」区块、无起卦三数/时区的展开区、无卦爻辞依据展开（当前只有本卦 `judgement` 一行，无动爻爻辞与变卦卦辞）。
- G3 云端失败提示是「云端暂不可用，记录已存本地」——本地记录在起卦时已写，文案语义成立，但不区分「收藏中/失败/可重试」的明确状态机；三套外观目前只有 busy 与 saved 两态。
- G4 无解读时（`aiInterpretation` 为 null）收藏仍可用（字段可空），详情页 AI 区块直接不渲染——行为正确但无任何提示「本条无解读」。

### 1.2 下载（图片卡）

数据流（已存在）：`ResultDisplay.handleDownload`（ResultDisplay.tsx:145-166）→ `cardDataFromIds`（`src/lib/imageGen.ts:326-351`）→ `downloadCardPng` → SVG→Canvas→PNG 下载。卡片版式 `renderCardSvg`（imageGen.ts:128-225）为 720×1080：卦形图 + 卦名 + 动爻/变卦标注 + **AI 摘要（前端截断 280 字，`aiSummarySource`，ResultDisplay.tsx:59-61）** + 感言（截断 6 行）+ 时间戳 + 水印。动爻用白色菱形 +「动」字标注（imageGen.ts:118-121），不依赖颜色。

**缺口：**

- G5 现有卡是「记录卡」，不是工单要求的「趣味分享卡」（公开话题 / 记忆点短句 / 具体卦意提醒 / 一句接话问题）。无样式选择、无下载前预览、无文案编辑。
- G6 三套外观共用同一 `onDownload`，无任何入口传样式参数；`ResultAppearanceProps`（`shared/types.ts:81-130`）也没有预览/选择相关回调。
- G7 图片下载与社区发布（`publishPost` → `POST /api/feed`，`src/lib/feed.ts`）目前是两个独立按钮，语义已分开，符合「不自动发帖」要求，无需改。

### 1.3 样稿（第三稿）

`docs/mockups/2026-10-27-card-modes/`：`content-v3.json` 是可审阅的文案源（合成卦例：渐 53、九三动、变观 20，三数 103/101/603），`dialogue-v3 / tryout-v3 / turning-v3` 三张 1080×1440 PNG 是同一卦例的三种内容方向比较稿；`collection-reading-v3.md` 是收藏详情的六节正文**样稿**（README 明确：正式收藏必须忠实保存用户当次解读，样稿只说明内容方向）。三稿均为手写合成内容，**不可硬套 64 卦**。

---

## 2. 最小改动范围与数据字段判断

**结论：数据字段足够，无需改后端。** 理由：

- 云端 `CloudRecord`（`src/lib/records.ts:26-43`）已含完整卦例全部字段，Worker POST 原样保存，收藏「完整解读不截断」已由现状保证。
- 趣味卡文案是**导出时前端生成**的临时内容，不入库；不新增 D1 字段、不加 Worker 路由，故也不触发 Worker 测试扩展（`cd worker && npm run build` 仍需回归通过）。

**最小文件范围：**

| 文件 | 改动 |
| --- | --- |
| `src/lib/shareCard.ts`（新增） | 纯 helper：由 `Hexagram`（本卦/变卦）+ 动爻 + 可选 AI 摘要，按三方向模板生成趣味卡文案（公开话题、hook、takeaway/提醒、接话问题）。零 LLM 依赖。 |
| `tests/lib/shareCard.test.ts`（新增） | 仓库 TDD 约定：覆盖 64 卦字段缺失、无 AI 解读、超长文案、动爻边界。 |
| `src/lib/imageGen.ts` | 新增 `renderShareCardSvg`（1080×1440 趣味版式，复用 `renderHexagramLines`、`escapeXml`、`wrapText`）与对应下载函数；**不动**现有 `renderCardSvg`。 |
| `tests/lib/imageGen.test.ts` | 扩展趣味卡 SVG 断言（尺寸、文案区块、动爻非颜色标识、无私密字段）。 |
| `src/components/sections/ResultDisplay.tsx` | 新增分享卡预览流：选择方向 → 预览/编辑文案 → 确认下载；收藏失败态细化（G3）。**不改收藏的数据内容**。 |
| `src/components/appearances/shared/types.ts` | `ResultAppearanceProps` 增加 `onDownloadShare`（或复用 `onDownload` 加参数）。 |
| 三套 `Result*.tsx` | 入口接回调（按钮/入口文案按各外观风格）。 |
| `tests/components/ResultDisplay.test.tsx`、三外观测试 | 预览流、失败/重试、无解读情境。 |
| `src/pages/Records.tsx` | 详情页补 G2：动爻爻辞 + 变卦卦辞（数据取自 `getHexagramById`，字段已在 `hexagrams.json`）、三数/时区展开区；不新增字段。 |
| `tests/pages/Records.test.tsx` | 详情展示扩展。 |

不改动：`worker/` 源码、`src/lib/ai.ts` SSE 协议、`storage.ts` 存储结构、已暂缓的 AI 显示问题。

---

## 3. 三样稿接入建议

三稿是同一合成卦例的比较稿，正式实现取其**内容方向**为三套模板，不取其具体句子：

| 方向 | 模板可行性 | 建议 |
| --- | --- | --- |
| `tryout-v3`（实用提醒·下一站先踩点） | 高：hook 可由卦名/卦意短语 + 动爻提醒句式稳定生成，actions 可取 AI 解读中的建议句或卦爻辞释义 | **推荐为默认样式**——模板可确定性生成、内容必然随实际卦例变化、不易流于空洞 |
| `dialogue-v3`（轻吐槽·先别覆盖存档） | 中：比喻句需素材库（按卦意大类）或 AI 润色，纯模板易重复 | 提供为可选切换 |
| `turning-v3`（共鸣·慢慢转弯） | 中：情绪句依赖措辞，纯模板易生硬 | 提供为可选切换 |

- **默认样式：实用提醒（tryout 方向）**。依据：模板生成的确定性最高，hook/basis/question 都能从结构化数据（卦名、卦辞关键词、动爻爻位、变卦名）可靠拼出，符合「内容随实际卦例变化」「不编造必然结论」。
- **提供切换**：下载预览面板内三选一（默认选中实用提醒），用户切换后文案即时重算；是否长期保留三方向由 Codex 决策。
- 每张卡固定保留：本卦卦形（六位自下而上编码）、卦名 + 卦序、「动 · 第 N 爻 → 变卦名」、`basis` 行（本卦 · 动爻 · 变卦）、易象阁水印。不带入原问题、三数、感言、完整解读（产品要求默认不带私密内容）。

---

## 4. 分享短文案：来源、对应关系、失败回退、LLM 代价

**来源（两层，默认第一层）：**

1. **本地模板生成（默认，零 LLM）**：`shareCard.ts` 按 `hexagrams.json` 的卦名、卦辞/象辞关键词、动爻爻辞释义、变卦名，套三种方向的句式生成。hook/提醒/问题均由实际本卦、动爻、变卦驱动；同一卦例 + 同方向输出稳定。样稿句子（「先别覆盖存档」「慢慢转弯」）只作为句式风格参考，不进入代码常量按卦硬编码。
2. **可选 AI 润色（显式按钮，待 Codex 决策是否纳入第一批）**：结果页预览面板内提供「让 AI 换个说法」按钮，仅在用户显式点击时发起**一次** `generateInterpretation` 同通道的请求（新 prompt，产出四要素 JSON），不静默调用、不在收藏路径触发、不做后台批量生成。代价：每次点击 = 1 次真实 LLM 调用（与现有「AI 解读」同量级，走同一 API Key 与配额）；用户须在预览中看到 AI 文案并可编辑后才下载。

**与实际卦例的对应**：模板入参为 `{main, changed, movingLine, aiSummary?}`，生成后卡片固定展示本卦/动爻/变卦三要素；不把趣味转述标注为经文（`basis` 行明确用卦名/爻位而非爻辞原文，爻辞原文如需出现须逐字取自数据文件）。

**失败回退**：

- 无 AI 解读：模板只用卦象数据生成，hook 降级为卦意句式（如「{卦名}，{卦辞关键词}」），takeaway 用动爻位提示；不虚构解读内容。
- AI 润色失败（AIError 各 code）：toast 显示既有错误映射文案（复用 ResultDisplay 现有 switch），预览面板保留模板文案可下载——不阻塞下载主路径。
- 模板字段缺失（脏 id 等）：`cardDataFromIds` 已有 null 回退先例，`shareCard.ts` 同样返回 null 并禁用入口，不崩溃页面。

**不伪造**：卡片不含评论数、投票、点赞、「大家都说」等虚构社区元素。

---

## 5. 分步实施计划与验证

| 步骤 | 内容 | 验证 |
| --- | --- | --- |
| S1 | `src/lib/shareCard.ts` 三方向模板 + `tests/lib/shareCard.test.ts` | `npx vitest run tests/lib/shareCard.test.ts`；用渐 53/九三/观 20 对照样稿方向人工核对 |
| S2 | `imageGen.ts` 趣味卡渲染（1080×1440）+ 测试扩展 | `npx vitest run tests/lib/imageGen.test.ts`；浏览器实际下载 PNG 核对内容与不重叠 |
| S3 | `ResultDisplay.tsx` 预览流 + 收藏状态细化 + `shared/types.ts` | `npx vitest run tests/components/ResultDisplay.test.tsx`（含无解读/失败/重试/长文案） |
| S4 | 三套外观接入入口 + 各外观测试 | 对应测试文件；320/390/1440 宽度手检不横向溢出 |
| S5 | `Records.tsx` 详情补展示（爻辞/变卦卦辞/起卦信息展开） | `npx vitest run tests/pages/Records.test.tsx` |
| S6 | 全量回归 | `npm test`、`npm run typecheck`、`cd worker && npm run build`（不改 Worker 路由，故 Worker 测试非必需但 build 必过）；旧 UI 文案 grep 无残留 |

每步完成后向 Codex 提交阶段报告，全部完成后再谈提交/发布（授权在用户）。

---

## 6. 待 Codex 决策事项

1. **默认样式**是否采纳「实用提醒」；三方向切换是否保留全部三套还是先上默认一套。
2. **AI 润色**是否纳入第一批：涉及真实 LLM 调用与用户配额，建议默认版不含，第二批再评估。
3. **重复收藏处理**（G1）：方案 A = 结果页收藏前调 `listCloudRecords` 做前端相似匹配提示（无后端改动，但多一次列表请求）；方案 B = 允许重复、仅在 UI 提示；方案 C = Worker 加幂等键（改后端，超出最小范围）。待定。
4. **趣味卡尺寸**：样稿 1080×1440，现有卡 720×1080，两套并存还是统一，涉及是否迁移旧卡。
5. 收藏详情「回看重点」（样稿 collection 区块的 recap/action）是否要在收藏时生成并存储——本方案**不存储、不生成**（不改动收藏原解读），如需展示仅从现有字段（卦辞/动爻/变卦）派生只读摘要，或纯不做。

## 7. 本步已做 / 未做

**已做**：上述现状调查（均为代码与设计稿实际读取）；本方案文档写入本文件。未运行任何命令、未改生产源码、未 commit/push/deploy、未触碰凭证与真实 API。

**未做**：所有 S1–S6 实现；测试运行与基线复核（本步未运行 shell，未编造任何测试结果）；AI 文字不完整问题（用户暂缓，未触碰）。
