# 易象阁 · WorkBuddy 执行工单

日期：2026-11-11（北京时间）

状态：**真实调用已验证，第一份 WorkBuddy 方案已收取并审查，需修订后实现**。方案在 `docs/reviews/2026-11-11-workbuddy-card-plan.md`；总指挥审查与下一批修订工单在 `docs/reviews/2026-11-11-workbuddy-card-plan-review.md`。下一批尚未发送。

独立内存会话已完成官网授权，实际 Read 工具已读取 `D:\eight\package.json`，Codex 已核对。WorkBuddy 完成调查并生成了唯一目标 Write 报告，但桥接权限字段兼容错误导致原写入被拒绝；Codex 收取该请求中的原文并保存，未冒充 WorkBuddy 直接写入成功。权限适配已修正并通过 10 项回归；真实 Write 端到端还需下一轮验证。生产源码未修改，也未提交或发布。此执行进程已经结束，内存认证不跨进程保留。

当前有效回执：`tmp/workbuddy-20261111/isolated-02/summary.json`；独立验证：同目录 `independent-verification.json`。`isolated-01` 是此前已超时的临时请求，不能复用其授权页。此次通过的工具调用和后续任务都来自同一 WorkBuddy ACP 进程，没有读取桌面认证缓存。

最新进展：

- 当前精简包移除了终端 TUI；单独默认启动无法进入 `/login`。标准 ACP 需要 `--serve --acp`，已实际握手成功，返回登录方式。
- 本轮曾通过标准 `authenticate(internal)` 拉起 WorkBuddy 官网，用户完成授权。但本次 CLI 在扫码前约 1.3 秒已取消登录，ACP 未正确结束失败等待。
- 只筛本次自建 PID 48820 的日志，确认恢复旧记录时出现 `AtRestEncryption / missing-key / role=cbc`，随后恢复对象有 session、无 accessToken，刷新失败；登录前强制 logout，之后出现 `CanceledError`。日志未显示令牌或账户获取失败、认证存储失败。注销文件 watcher 取消新登录是有源码依据的竞态推断，不是日志直接证明。
- 未提取桌面认证缓存或密钥。已经改为该安装包支持的 `CODEBUDDY_CREDENTIALS_IN_MEMORY=1`、独立 `CODEBUDDY_CONFIG_DIR` 和明确的 `CODEBUDDY_INTERNET_ENVIRONMENT=internal`，避开桌面认证文件恢复与 watcher；默认文件日志关闭，只保存脱敏的阶段与错误类别。
- 新授权 URL 的主机实际为 `www.workbuddy.cn`。此为真实 WorkBuddy 安装包的标准协议认证，没有调用独立 CodeBuddy 产品。
- 验证与方案执行必须在同一个进程内完成。关闭进程后，内存登录不会保留；新的 `-p` 进程不能用于判断该内存会话是否成功。
- 当前桥接：`tmp/workbuddy-20261111/acp-isolated-workbuddy.py`，阶段回执：`tmp/workbuddy-20261111/isolated-01/summary.json`。尚未将握手、网页授权或 session/new 单独当成真实工具执行成功。

以下保留此前调查记录供回溯，状态以本节和最新阶段回执为准。

接入核查（2026-11-11）：

- 最初电脑操作接口拒绝访问 WorkBuddy 窗口。用户随后提供 `D:\紫薇\skills\workbuddy-harness\SKILL.md`，改按该技能进行接入。
- doctor 找到 WorkBuddy 安装包内置 CLI；未发现已配置的 Open API 环境变量或该 harness 默认存储的 OAuth token。
- 用仅允许 Read/Glob/Grep 的只读探测任务验证。第一次连接本机 127.0.0.1:8633 被沙箱 EACCES 阻止；授权环境下重试已到达 WorkBuddy 自身登录校验。
- WorkBuddy 返回 `Authentication required. Please use /login command to sign in to your account`；工具调用数为 0，没有读到探测文件，没有真实模型标识。不能将进程退出码 0 当作接入成功。
- 使用的是 WorkBuddy 自己的入口：`C:\Program Files\WorkBuddy\resources\app.asar.unpacked\cli\dist\codebuddy-lite-wb.mjs`。未切换到 CodeBuddy，未提取桌面私有登录缓存。
- 证据：`tmp/workbuddy-20261111/probe-02/summary.json`。用户完成该 CLI 自身的 `/login` 后，先用新的日志目录重跑只读探测，通过后再交接本工单。

交互登录尝试（用户已授权“你运行我登录”）：

- 启动该内置 CLI 的默认交互入口，先出现代理处理 TypeError 与沙箱本机连接限制。沙箱外重试仍出现代理处理错误。
- 仅清除登录子进程继承的 HTTP_PROXY/HTTPS_PROXY/ALL_PROXY，代理异常消失，但交互 CLI 立即以 0 退出，没有出现可输入 `/login` 的界面。
- 另直接启动可见的 Node 控制台也随即退出。曾创建的 `WorkBuddy Login` PowerShell 窗口只用于保留启动诊断，不代表登录界面已就绪。
- 已读取该安装包 `--help`，其宣称默认启动交互会话；本机实际行为未达到这一点。不能将打开窗口或退出码 0 说成已成功登录。
- 按 harness 的授权说明，当前改走官方 Open API 需要已登记应用的 client ID、client secret、redirect URI，随后由用户完成 OAuth；当前未配置这些参数。也可在该 WorkBuddy 版本的交互登录入口修复后重新验证。
- 未绕过登录、未读取桌面私有认证缓存、未调用 CodeBuddy 替代 WorkBuddy，也未发送实施工单。

## 分工

- 用户：确定产品意图，以及最终提交、推送和发布授权。
- Codex：总指挥，负责范围和优先级、方案决策、任务拆分、独立验收与发布把关。
- WorkBuddy：执行方，负责代码调查、实施方案、具体修改、自测和交付报告。不要把本工单中的待办写成已完成。

## 基线和工作区

项目目录：`D:\eight`。先读取 `AGENTS.md`，涉及部署或环境时另读 `AGENTS.project.md`。

本次核查时本地 `main` 和 GitHub `main` 均为 `9505c538d1a442ebcf7ce7fbf319d50fb06eb773`（2026-11-06）。该提交的 Cloudflare Pages 检查为 success，完成于北京时间 2026-11-06 15:28:41；2026-11-11 正式首页 HTTP 200。

开始工作前重新核对 Git 状态，不假设基线仍未变化。本次已有未提交内容：

- `public/sitemap.xml` 的既有日期变化。
- `docs/mockups/2026-10-27-card-designs/`、`docs/mockups/2026-10-27-card-modes/` 设计稿。
- 两份学习社区/公开分享规划、`.tmp-wrangler.err`、`verify-local.ps1`。
- 本工单。

保留这些文件，不清理、不覆盖、不把它们顺手纳入提交。不要修改 `server/` 旧后端。未经用户明确要求，不 commit、不 push、不 deploy、不操作生产数据库和密钥。

2026-11-11 Codex 刚完成：根目录 522 项测试通过、根目录 typecheck 通过、Worker build 通过。此基线不替代实施后的自测。

## 第一批：收藏完整解读与下载趣味卦卡

### 第一步：调查并交付最小实施方案

这是本次先执行的工作。先交付方案供 Codex 审查，暂不改生产源码。三种分享样稿仍是候选，没有用户最终选版记录。

阅读：

- `docs/mockups/2026-10-27-card-modes/README.md`（以第三稿为准，第二轮长图方案已被用户纠正）。
- 同目录 `content-v3.json`、`collection-reading-v3.md`、`index.html` 和三个 `*-v3.png`。
- `src/components/sections/ResultDisplay.tsx`。
- `src/lib/imageGen.ts`、`src/lib/records.ts`、`src/lib/storage.ts`。
- `src/pages/Records.tsx`、三套外观的结果页组件，以及相关测试。

向 `docs/reviews/2026-11-11-workbuddy-card-plan.md` 写入：

1. 现有收藏、历史详情、图片下载的实际数据流与缺口，列出代码位置。
2. 最小改动范围、数据字段是否足够、是否需要后端改动；如无需改后端，明确给出理由。
3. 三种下载样稿的接入建议：推荐默认样式、是否提供切换，以及选择的依据。保留待总指挥决策的事项。
4. 分享短文案从哪里来，怎样对应实际本卦、动爻、变卦和提问；生成失败或没有 AI 解读时怎样处理。不能把合成样稿原样套给所有卦例，不能静默增加真实 LLM 调用。
5. 分步实施计划和每步验证方式。方案完成后报告已完成/未完成事项，等待 Codex 审查后再进入实现。

### 产品要求

**收藏：**

- 保存到「我的卦册」的一条完整卦例，保留原问题、起卦信息、本卦、动爻、变卦、当次完整 AI 解读和已有个人感言。
- 列表封面方便查找，进入详情可读完整内容；摘要或回看重点不能替换正文。
- 保存时不能改写、截断或覆盖用户当次获得的解读。样稿中新写的六节正文只用于说明内容方向，不能替换历史真实记录。
- 需要正确呈现保存中、成功、失败和重复操作；云端失败不可显示云端收藏成功。

**下载：**

- 导出可保存到手机的趣味图片卡，内容独立组织为公开话题、有记忆点的短句、具体卦意/提醒和一句能接话的问题。
- 现有三种方向：轻吐槽“先别覆盖存档”、实用提醒“下一站先踩点”、共鸣“慢慢转弯”。它们是同一个合成卦例的比较稿。
- 内容随实际卦例变化；保留正确的本卦、动爻和变卦信息。不得把趣味转述标成经文，不编造真实评论、投票、后续或必然结论。
- 默认不带完整私密原问题、三数或感言；建议下载前预览可公开的话题与文案。
- 区分图片下载与社区发布，不自动向外部平台或社区发帖。

### 实施阶段的验收标准

- 三套外观都能正确使用收藏和下载入口。
- 覆盖 320、390、1440 CSS 像素宽度，页面不横向溢出。
- 长问题、长解读、无解读、无备注、失败及重试情境有正确行为。
- 卦形沿用项目六位自下而上的编码约定，动爻标识不能仅依赖颜色。
- 图片正文、标识、页脚不重叠或越界；导出 PNG 能真实下载并核对实际内容。
- 根目录 `npm test`、`npm run typecheck`、`worker/` 下 `npm run build` 通过；若改 Worker 路由，再运行 Worker 测试。新增纯 helper 按仓库要求配相应规格测试。
- 交付可复现的检查步骤、实际测试结果和截图，明确检查的是本地、预览还是线上。
- Codex 独立验收后再准备提交/发布，发布授权由用户给出。

## 第二批：对比度验收复审收尾（待第一批方案审查后排期）

阅读 `docs/reviews/2026-11-04-contrast-algorithm-review-handover.md` 和最近返工记录。重点复核 4 个动态夹具：`parent-drift`、`parent-drift-once`、`descendant-animation`、`fixed`。

- 静态 DOM 27/27 不等于 31 个原始夹具全部覆盖；不能把未验证项目写成通过。
- placeholder 不在当前工具量程内；手机放大 200% 后极窄视口下数字框约 23×39px 仍是已知可用性边界。
- 交接表仍有旧 13/13 和“未提交/推送/部署”表述，更新时以 Git、最新产物和真实发布证据为准。
- 执行方自测与独立复审结论分开，P2 是否关闭由 Codex 复核证据后判定。

## 暂缓项：起卦后 AI 解答显示不完整

用户明确表示待出现真实案例后再提供。11 月 6 日修的是首页「今日卦境」的今译截断，不代表这一问题已修复。暂不因此调整 LLM token 预算、流式协议或结果页渲染，也不为排查而产生真实模型调用。

## 交付约定

每次报告必须区分：方案、已改源码、已自测、待独立验收、已提交、已推送、已上线。给出文件路径、检查结果和真实阻塞，不只回复“完成”。

本工单的第一步交付是实施方案；当前因 WorkBuddy CLI 需要认证且交互登录未能启动，尚未向执行方发送，须在接单后更新状态。
