# 变更记录

## 2.4.2 (Desktop) - 2026-12-02

### Fixed
- 修复 `2.4.1` 中 `textarea.form-input` 高权重选择器覆盖 `.capture-prompt` 导致「沉淀指引」弹窗提示词框被压缩为 84px 截断正文的问题，改为零权重提升的 `:where(textarea).form-input` 并将 `.capture-prompt` 扩展至 `410px` 完整展示全部 5 段提示词；同步优化弹窗初始焦点（不再给 `tabindex="-1"` 弹窗或只读文本域加默认蓝框）、按钮内联「已复制提示词」反馈，并统一「组织进化」页 `搜索改进包` 内嵌图标搜索框样式。

### Maintenance
- 同步 `desktop-v2.4.1` / `desktop-v2.4.2` 发布与验收状态至技术文档索引、版本发布指南、产品需求文档、架构设计与仓库 `README.md`。
- 清理工作区残留临时目录（`.screenshots`）与 2 条已过期的历史 `git stash`；将 `codex/website-download-docs` 快进合并至 `feat/product-website` 并移除冗余分支及工作树，仓库最终仅保留 `main` 与 `feat/product-website`。

## 2.4.1 (Desktop) - 2026-12-02

### Fixed
- **Antigravity 宿主插件 MCP 探测误报与漏扫**：`discoverExternalMcps()` 兼容插件目录下的 `plugin.json`、`mcp_config.json`、`.mcp.json` 与 `mcp.json` 并按插件与服务 ID 去重，保留越界路径与非法文件名安全拦截；彻底消除 `figma/plugin.json` 触发的底部红框误报并准确识别 `feishu` / `figma` 插件自带 MCP。
- **全局焦点环被裁剪问题**：引入浅/深双模 `--shadow-focus`（边框高亮 + 3px 柔和光晕），统一 `input`、`textarea`、自定义下拉框与搜索框的焦点样式并修复 `textarea.form-input` 高度压扁；为 `.modal-body` 及各类滚动列表补足水平留白，并将紧凑/裁剪容器内交互项统一改为内嵌焦点环，消除弹窗与列表焦点蓝边裁切。

### Changed
- **重构「能力中心」与「AI 终端」外部 MCP 视图**：「能力中心 → MCP 连接器」底部收敛为默认收起的「各终端已有 MCP」摘要条，展开后按终端分组并在分组头展示精简 `~/` 路径，单行仅保留服务名、同类高亮、参数计数（悬停看键名）与中性来源标签（`手动配置` / `xxx 插件自带`）；「AI 终端」页、相关产品/技术文档及 Figma 双模设计稿（`rOLfXeUnXj5UMKBUo0B4c5`）同步更新。

## 2.4.0 (Desktop) - 2026-12-02

### Added
- **双模外观体系与窄轨五导航壳层**：全面落地 Figma `rOLfXeUnXj5UMKBUo0B4c5` 34 个浅/深语义色板，支持「跟随系统 / 浅色 / 深色」三态切换与主副窗实时同步；左侧升级为 68px 窄轨五导航（「总览」「项目」「能力」「终端」「进化」）+ 底栏帮助文档 `?`、外观切换与版本状态，新增 `⌘K` 全局命令面板与「帮助及软件更新」浮层。
- **内置人机双读产品文档中心（`G-S03`）**：随应用内嵌官方 5 篇手册与 `llms.txt`，离线可读并支持全文搜索、「复制给 AI」、弹出最小权限独立副窗及页内动作直达；应用启动时只读原子同步至 `~/.zhishu/docs/`（`0o444` 防篡改）供本机 AI 工具按需检索。
- **官方岗位插件批量一键更新（`M2-S04` / `G-S02`）**：在「能力中心」（全终端聚合）与「AI 终端」（当前单选终端作用域）提供批量审查更新，自动隔离本地漂移项、按「插件 × 终端」独立原子写入与回滚，并支持部分失败单项重试。
- **MCP 协议收敛、多认证与双源只读探测（`M2-S03` / `M2-S03a`）**：收敛为 `stdio` 与 `Streamable HTTP`（兼容 `http`，不支持旧版 SSE），新增免认证 / 本机密钥（`0o600`）/ 引用系统环境变量（`env_ref`，支持内置飞书与自定义 MCP）/ 宿主 IDE OAuth 授权登录（零令牌代存），支持双源只读已有配置与宿主插件指纹去重、`stdio` 运行时预检与显式测试连接；同步更新 `schemas/mcp.schema.json`。

### Changed
- **五大工作台重构（M0–M4）**：「中枢总览」新增 4 项态势 KPI、项目健康矩阵与零项目零插件冷启动 3 步引导态；「项目规范」合并项目列表与项目规则为主从分栏工作台；「能力中心」升级 2×3 岗位插件网格；「AI 终端」增加当前终端作用域批量更新与外部 MCP 探测条；「组织进化」补充 5 阶段推进轨道与远端发布直达对照。

## 2.3.3 (Desktop) - 2026-11-30

### Changed
- 项目规则全栈区合并为 JS/TS、Go、Java、Python 四个安装项，开发与文档规则一起勾选、一起预览安装；旧项目部分选择单独标识，底层规则包和 CLI 契约不变。桌面目标工具仅保留 Codex、Antigravity、TRAE，旧目标配置继续可读，变更仍需预览确认。

### Fixed
- 桌面端「插件与技能」「AI 工具」先读取本地内容、后台检查插件发布；目录与工具盘点独立显示，两页共享 10 秒读取缓存并合并进行中的请求，避免切页重复等待。补齐首次加载与失败状态；手动检查不锁定侧栏，写入后强制刷新并阻止旧结果覆盖新状态。

### Maintenance
- 补齐多文件改进包的 CLI 入口与 Schema 说明，修正规则进化发布归属查询、UI 规则已发布状态及应用本机存储说明，明确旧多来源注册表的历史兼容范围。

## 2.3.2 (Desktop) - 2026-11-29

### Added
- 增加阿里云独立 Nginx 更新站点、Mac / Windows 下载与校验入口、发布同步工具及运维说明。

### Changed
- 软件版本查询与 Mac / Windows 安装包改为国内通道优先，传输失败回退同一版本的 GitHub 文件；摘要冲突、安全拒绝及用户取消不触发回退。
- 国内元数据按固定结构、大小和期限读取；下载继续核对大小、SHA-256 并在安装前复核。发布工作流生成 `desktop.json`，国内同步工具验证正式 Release 四项资产后原子切换最新清单，禁止降级或覆盖不同内容的历史版本。
- 同步国内更新入口、发布运维与旧客户端首次手动安装说明；规则、插件及 CLI 保持 `2.2.0`。

## 2.3.1 (Desktop) - 2026-11-29

### Fixed
- 修复慢网下载仍有进度却在 25 秒后中断的问题：响应头到达后清理连接计时，正文继续由空闲期限与用户取消管理。
- 校验清单按流读取，保留空闲超时、取消、64 KiB 限制与资源清理；新增五项回归测试，旧实现可稳定复现失败。
- 配套规则、插件与 CLI 仍为 `2.2.0`；同步公开资产和跨版本更新的实测结果，明确 npm registry 发布尚未完成。

## 2.2.0 (Rules / CLI / Plugins) / 2.3.0 (Desktop) - 2026-11-29

### Changed
- GitHub 内容 Release 同时提供可安装的 CLI 压缩包、规则与插件归档及 SHA-256 清单，使用正式发布说明；新增 `smoke:release` 验证公开安装包与三类项目初始化、校验和更新。npm 渠道独立核验。
- 规则进化按现有规则的不足、完善方案、判断依据与具体修改组织 PR 摘要；归并保留原有分析，展示最终文件片段并折叠阶段性审核报告，同步六岗位捕获入口与客户端提示词。
- 补齐设计交付规则与执行 Skill：唯一界面清单维护稳定编号，Page / Section / 画板引用同一契约；关联同步基础覆盖、执行步骤、入口索引与文档模板，按明确采用决定更新本项目设计源。
- 同一 GitHub Release 分发规则与插件独立归档；桌面插件页检查更新、AI 工具重查获取正式候选，摘要和来源校验后仍须预览确认安装。网络或发布异常保留当前安装内容。
- PR 合并、规则发布、插件发布和本地安装分别反馈；用归档来源提交包含关系核对发布，不按版本名称推断。真实联调修复 `gh pr list --head owner:branch` 漏查已有 PR 的问题，改用 REST 精确查询。
- Figma 采用 `00_设计基础` / `01_界面设计`、模块码画板编号，补充检查更新入口及合并/发布状态；命名纳入设计审计，XMind 与界面索引同步。
- 客户端统一使用一个智枢规则库，移除来源管理、规则来源切换与企业必选包；导入记录归插件与技能，不做旧配置迁移。
- AI 工具使用单选 Toggle：进入默认第一项，资产与统计按当前工具筛选，刷新保留有效选择。
- 规则进化改成“一个主题、多文件、一个 PR”：新增 Core 改进包契约与存储、CLI `evolve propose/packages`、显式排队、隔离副本、Draft PR、Codex 关联同步、内容检查、独立只读复核与同分支更新；支持补充要求、取消、重试、重新取 main 与 PR 状态查询。不开启自动合并或发布。
- 客户端移除官方文档巡检、巡检设置、覆盖扫描及旧提案直写/逐条提交入口，历史写入记录只读保留；旧 Core API/CLI 仍用于开发诊断。
- 六岗位共享开发经验沉淀工作流，新增五个捕获入口并同步原全栈入口，共 6 插件 / 48 Skills；新增改进包 Schema，共 9 套 JSON Schema。
- 同步 PRD、技术总览、安装说明、XMind 与 Figma；更新来源清单。验证、真实模型运行、GitHub 联调和发布状态分别记录。

## 2.2.0 (Desktop) - 2026-11-26

### Added
- **全产品冲突恢复与异常态闭环出口**：
  - 项目规则新增可审查的「覆盖修复」（`allowDriftRepair`）与「强制卸载 / 清理孤立锁文件」（`planForceUninstall` / `applyForceUninstall`），严格保留 `.agent-rules/overrides.md` 与项目非受管文件；「我的项目」「项目规则」「规则进化」补齐手动「刷新」与更新态「重新检查」。
  - 插件、技能与 MCP 冲突行全面补齐 **「覆盖修复」**（`force: true` 差异预览）、**「强制卸载」** 与 **「清除记录」**（`forgetReceipt`），彻底消除漂移、目录被删或宿主 CLI 缺失时的永久死锁。
  - 「来源管理」新增来源「编辑」（`sources:update`）与移除二次确认；「插件与技能」新增自定义 MCP 编辑与重复 ID 校验、MCP 抽屉「显示明文」切换；「AI 工具」支持 MCP 版本更新检测、旧版 MCP 回执接管（`mcp:inspect-legacy` / `mcp:adopt-legacy`）、旧版 Codex 插件目录迁移接管以及接管弹窗逐项勾选。
  - 「规则进化」新增提案「重新打开」（`evolution:reopen`）、「归档」（`evolution:archive`）、「恢复默认巡检源」（`evolution:reset-watch-sources`）、巡检运行态恢复（`evolution:watch-status` / `evolution:watch-state`）、预览弹窗内「重新检测并重预览」、未保存补丁放弃确认以及同机 CLI 提案目录 `fs.watch` + 窗口聚焦自动刷新；CLI 补齐 `zhishu evolve recheck` / `reopen`。

### Fixed
- **P0 闭环、状态机与安全修复**：
  - 项目操作锁、资产操作锁、MCP 锁与进化锁统一升级为结构化 PID/TTL 锁，解决崩溃后死锁无法恢复的问题；`inspectProjectRoot` 显式检出孤立 `.agent-rules.lock.json` 并去重损坏配置问题。
  - 旧版过期回执（如 `v0.1.5`）遇磁盘合法官方插件（如 `v2.1.0`）时自动以磁盘现行官方快照生成干净接管候选，并统一使用 `computeCanonicalSourceDigest` 规范摘要；`PluginLibrary.list()` 忽略 `.DS_Store` / `Thumbs.db` 并隔离单条损坏快照。
  - `McpConfigEngine` 引入 JSON 键序规范化哈希、损坏配置安全降级预览、HTTP 带连字符 Header（如 `X-API-Key`）、Codex 引号表头 `[mcp_servers."id"]` 与 CRLF 兼容，并修复 `maskedBefore` 对自定义 `secret: true` 字段的脱敏遗漏。
  - 规则进化修复通道 2 Go/Python 规则路径与 10 项默认锚点标题、修复 `conflict` 提案编辑补丁后 `recheck` 落盘与 `approved` 指纹去重、拦截 `input.id` 覆写与 3xx 重定向 SSRF、将 Git 同步缓存标记为只读防 `reset --hard` 覆盖，并为官方文档巡检接入 `electronGenericFetch` 系统代理。
  - 应用内更新器修复 `checkNow()` 状态机死锁、下载中断/超限时的流关闭与 `.part`/`.sh` 清理、空闲超时与背压控制、macOS 替换脚本 4 处边界缺陷、Windows `shell.openPath` UAC 提权及 `electron-updater` 取消令牌。
  - CLI 改用严格参数解析器，支持 flag 位于目录参数之前精准作用于目标目录并拦截未知参数。
- **P1/P2 交互体验、跨宿主与打包瘦身**：
  - 全应用弹窗与抽屉改为内联报错展示，修复遮罩覆盖报错；`App.tsx` 统一 `effectiveSelectedRulepacks` 合并企业必选包、为所有页面增加同步防重入锁与侧边栏写操作保护、同步修复 `applyPreview`/`recoverProject` 模式切换；修复 `Dropdown` 贴近滚动边缘打开即闪退与 `PreviewDialog` `Esc`/焦点管理。
  - 扩展 macOS/Linux/Windows GUI 场景下 Codex CLI 探测路径与单飞缓存；`tools:snapshot` 合并冗余探测请求；TRAE 探测兼容 `/Applications/TRAE CN.app`；处理 `codex` 与 `generic` 共用 `~/.agents/skills` 的提示与互斥。
  - 移除未使用的 `react-icons`（85 MB）并将已打包前端依赖移至 `devDependencies`，使 macOS DMG 体积降至 ~124 MB；`electron-builder.config.cjs` 改为按环境变量条件配置 `mac.identity`；补齐 `ci.yml` 桌面 `typecheck`、`desktop-build.yml` 核心/适配器/插件监听与 `desktop-release.yml` 前置发布说明门禁。

## 2.1.3 (Desktop) - 2026-11-26

### Fixed
- **macOS Apple Silicon 安装包签名修复与门禁校验**：新增 [after-pack-mac-sign.cjs](packages/desktop-app/scripts/after-pack-mac-sign.cjs) 在未配置 Apple Developer ID 时执行完整 ad-hoc 深度重签，并在 [verify-update-assets.mjs](packages/desktop-app/scripts/verify-update-assets.mjs) 增加 `Contents/_CodeSignature/CodeResources` 与 `codesign --verify --deep --strict` 门禁，修复 `2.1.2` 下载安装后被 AppleSystemPolicy 拦截无法启动的问题。
- **Antigravity / OpenAI Codex / TRAE 三端插件与 Skill 图标补全**：为 6 个内置官方岗位插件补齐 `assets/logo.svg`、`logo` 与 `interface` 元数据，为 43 个 Skills 补齐 `assets/icon.svg` 与 `agents/openai.yaml`；Codex 适配器自动补全 `.codex-plugin/plugin.json`；「AI 工具」页新增内容摘要比对支持同版本号一键更新。
- **桌面端 GitHub 网络系统代理适配与瞬态重试**：新增 [resilient-fetch.ts](packages/desktop-app/electron/resilient-fetch.ts) 与 [electron-fetch.ts](packages/desktop-app/electron/electron-fetch.ts)，主进程全链路改走 Chromium `electron.net.fetch` / `electron.net.request` 自动继承系统代理与 PAC 配置，增加单次瞬态重试、超时控制与中文限流/代理错误提示。
- **版本检查错误 Tips 自动消失与手动关闭**：[App.tsx](packages/desktop-app/src/App.tsx) 右下角 `.software-toast` 增加 6 秒自动消失计时与 `×` 关闭按钮，移除无可用更新时侧边栏重复残留的错误文本。

## 2.1.2 (Desktop) - 2026-11-26

### Added
- **桌面端应用内安全下载、双向 SHA-256 校验与一键安装**：
  - `.github/workflows/desktop-release.yml` 发版自动生成并上传 `SHA256SUMS.txt`；[desktop-releases.ts](packages/desktop-app/electron/desktop-releases.ts) 同步解析 `SHA256SUMS.txt` 与 GitHub Release 资产 `digest` / `size`。
  - 新增纯 Node 下载校验引擎 [desktop-updater.ts](packages/desktop-app/electron/desktop-updater.ts) 与重构后的 [software-update.ts](packages/desktop-app/electron/software-update.ts)：支持受信任 GitHub CDN 重定向守卫、流式下载进度、双向 SHA-256 交叉核验、本地完整包缓存复用与旧包清理、启动前 TOCTOU 复核、中途取消（`software-update:cancel`）、macOS 可写目录原子替换重启（不可写回退自动打开 DMG）以及 Windows 自动拉起已校验安装向导。
  - 侧边栏版本卡片新增进度条、「取消」按钮、`已就绪` 显式确认态与失败后的「浏览器下载」兜底链接。
  - 新增 [desktop-updater.test.mjs](packages/desktop-app/tests/desktop-updater.test.mjs) 并扩充 [desktop-releases.test.mjs](packages/desktop-app/tests/desktop-releases.test.mjs) 单元测试。

## 2.1.1 (Desktop) - 2026-11-26

### Added
- **「AI 工具」旧版回执与未纳管官方插件显式接管（零静默写入）**：
  - `@zhishu/core` 新增 `UserAssetStore.adoptReceipt()`（互斥锁 + 真实目录核验 + 拒绝覆盖已有回执 + `0o600` 原子写入，绝不修改目标插件目录）。
  - 桌面端新增 `assets:inspect-legacy`（只读扫描旧版 `zhishu-desktop` 回执及 `~/.gemini/config/plugins/` 下满足 `author.name === "智枢官方"` 的未纳管官方 `zhishu-*` 插件，严格排除第三方插件、幽灵回执与符号链接）与 `assets:adopt-legacy` 受控 IPC，配套「接管旧版」提示条与「接管旧版记录」预览弹窗。
  - 新增 [legacy-takeover.test.mjs](packages/desktop-app/tests/legacy-takeover.test.mjs) 自动化单元测试。

### Changed
- **按完整产研设计流程重构「04 · AI 工具」页面**（同步更新 PRD、产品结构图 XMind、架构设计、Figma `04 · AI 工具` / `04-C` 画板与前端实现）：
  - 工具探测卡片补齐支持能力摘要与分类计数，列表头新增状态计数汇总（正常 / 可更新 / 需处理）与「查看全部」复位。
  - 已安装清单重构为单行左信息 / 右操作紧凑横排与 `~/...` 精简路径，并按状态条件显隐操作控件（已是最新单版本隐藏版本下拉框与「更新」按钮；存在更高版本显「可更新至 vX.Y.Z」与主按钮「更新」；仅 `>= 2` 本地候选版本显紧凑自定义下拉框）。

## 2.1.0 - 2026-11-26

### Added
- **三通道规则自动进化引擎与第 5 一级模块「规则进化」**：
  - 新增第 8 套数据契约 [schemas/evolution.schema.json](schemas/evolution.schema.json) 与平台无关进化引擎 [packages/core/src/evolution.ts](packages/core/src/evolution.ts)（`EvolutionStore`、ACE 原子增量补丁计算 `computeAtomicDeltaPatch`、跨项目只读覆盖扫描 `scanOverridesForPromotions`、防 SSRF 官方文档巡检 `watchOfficialDocs`、敏感凭据与私有路径硬阻断 `detectSensitiveContent`、写入后自动门禁与回滚 `validateEvolutionTargetFile`）。
  - 新增 `zhishu evolve` CLI 子命令（`capture` / `list` / `scan-overrides` / `preview` / `apply --apply` / `reject` / `export`）与第 43 个官方技能 [fs-evolution-capture](plugins/zhishu-fullstack-dev/skills/fs-evolution-capture/SKILL.md)，默认投递至同机智枢桌面端收件箱。
  - 桌面端升级为左侧 5 模块导航，新增 [EvolutionPage.tsx](packages/desktop-app/src/EvolutionPage.tsx) 与主进程 [evolution-operations.ts](packages/desktop-app/electron/evolution-operations.ts)（12 个受控 `evolution:*` IPC 与实时巡检进度推送），支持右侧提案审阅抽屉、聚焦增量行号的双栏 Diff 审批弹窗、只读源拦截、补丁导出与官方文档巡检源管理。
  - 完整补充 `@zhishu/core`、`zhishu-desktop` 与 CLI E2E 规则进化自动化测试套件。

### Changed
- **XR 空间界面与布局参数官方校准**：对照 Apple visionOS HIG、Meta Horizon OS 与 PICO OS 官方规范校准视距、热区与空间安全参数，并同步至对应底层规则包与 5 份 XR 空间 UI Skills。
- **工作区资产精简**：清理历史 `1.x`/`2.0.0` 独立桌面发布说明与已退役的 `adapters/{codex,qoder}/templates/` 静态迁移副本（历史记录保留于 Git 与 `CHANGELOG.md`）。

### Fixed
- 修复「项目规则」页选择「智枢官方源」时因残留 `releasedInOfficial015` 字段导致 6 个 2.0 新增规则包错误置灰不可选的问题。

## 2.0.0 - 2026-11-25

### Changed
- **全面更名为智枢（ZhiShu）并统一双轨 2.0.0 发版**：统一仓库包名（`@zhishu/core`、`@zhishu/adapter-codex`、`zhishu`、`zhishu-desktop`）、CLI 命令 `zhishu`、桌面端 `productName`（`智枢`）/ `appId`、官方 `3-W1` 矢量图标、发布资产名与全量产品/技术文档；规则包/CLI/岗位插件（`v2.0.0`）与桌面端（`desktop-v2.0.0`）统一升至 `2.0.0`。
- **桌面端重构为 2.0 左侧 4 模块架构**：升级为「我的项目（含项目规则工作台）」「插件与技能」「AI 工具」「来源管理」四大工作台；优化「项目规则」首次安装主操作为「安装规则 → 变更预览 → 确认安装」；全应用界面文字统一改为系统默认无衬线字体（macOS 苹方 / Windows 微软雅黑），仅代码与 Diff 预览框保留系统等宽字体。

### Added
- **20 个底层规则包（158 份规则文档）与跨设备 XR 空间 UI 规范体系**：
  - 新增 `ui-design`、`project-docs/ui-design`、`xr-common`、`product-pm`、`3d-art`、`ta-vfx-shader` 等可选规则包。
  - 新增 [08-XR空间布局与摆放架构规范.md](rulepacks/ui-design/其他规则/08-XR空间布局与摆放架构规范.md)（80% 跨设备空间拓扑/多窗/Ornaments/Yaw-only 生成/防穿模/Z 景深底座 + 20% Apple Vision Pro / Meta Quest / PICO 设备差异适配矩阵）与 [17-XR空间UI实现规则.md](rulepacks/unity/其他规则/17-XR空间UI实现规则.md)（Unity World Space、Yaw-only 投影、Lazy Follow 阻尼、碰撞避让与一体机性能），并联动更新 `product-pm` 与 `xr-common`。
  - 完善五种技术栈的技术文档规则，将 Code Wiki、源码核查、实测验证与增量同步流程融入既有文档规范。
- **6 大官方岗位插件（42 个 Skills）与确定性校验脚本**：
  - 落地产品经理（8）、UI 设计师（7）、三维设计师（6）、技术美术 TA（5）、Unity 开发工程师（8）、全栈开发工程师（8）共 6 大岗位插件、42 个 Skills，新增覆盖产品规划、UI 布局设计、Unity 实现与 WebXR/visionOS 跨端实现的 4 份空间 UI 协同 Skills。
  - 为核心 Skills 内置确定性脚本（`validate-xmind.mjs`、`figma-audit.js`、`check-markdown-links.mjs`），支持 Antigravity、OpenAI Codex、TRAE 与通用目录（`~/.agents/skills`）预览同步。
- **独立 MCP 脱敏配置与三级资产来源治理**：
  - 内置 `飞书 MCP` 预设并支持添加自定义 `stdio` / `http` MCP，密钥仅落盘本机 `0o600` 配置且预览自动脱敏。
  - 新增企业源（支持私有 Git / 本地目录、企业必选规则锁定与 `0o600` 凭据隔离）、个人源与内置只读官方源管理。
- **CLI 多岗位扩展与跨文件一致性总门禁**：
  - `zhishu` CLI 新增 `init --rulepacks`、`recover` 与 6 平台 `--targets`（`codex,antigravity,trae,qoder,cursor,workbuddy`）。
  - 新增 `scripts/validate-plugins.mjs` 与 `scripts/validate-consistency.mjs` 总门禁接入 `npm run check`，统一守护适配器声明、规则统计、插件统计、XMind 结构图与文档链接一致性。

## 0.1.5 - 2026-09-27

- 卸载默认显示受管文件数量、`AGENTS.md` 处理方式和保留文件清单；需要逐行差异时可使用 `uninstall --details`。`uninstall --apply` 继续复核卸载计划，成功后只显示结果摘要。

## 0.1.4 - 2026-09-26

- 安装和卸载项目规则时逐字保留原有入口文件，包括空文件、无末尾换行和 CRLF 换行。
- 为新安装记录入口文件原本是否存在；旧版锁文件继续按原有格式处理。

## 0.1.3 - 2026-09-26

- 修复卸载项目规则后，已有 `AGENTS.md` 入口末尾多出空行的问题。

## 0.1.2 - 2026-09-26

- 新增 `agent-rule uninstall`：先预览卸载差异，再用 `--apply` 显式移除业务项目中的受管规则；保留本地覆盖规则与其他非受管文件。
- 移除未实现的 TRAE 专用适配资料；TraeCode 可按其官方规则设置读取项目中的 `AGENTS.md`。
- 清理过时的过程文档、过程脚本、重复示例和历史规则副本；历史版本仍可通过 Git 查阅。
- 在规则包 Release 资产中附带仓库 `LICENSE`，并将其纳入项目安装、完整性校验与更新差异。

## 0.1.1 - 2026-09-25

- 在通用入口规则中明确：更新共享规则必须先审查差异，并由用户决定是否应用。
- npm 包新增中文包级 README；CLI 命令入口和注册表独立安装纳入自动测试。
- 为 npm 发布工作流配置 GitHub Actions Trusted Publisher，并固定兼容的 npm CLI 版本；本版本已通过 OIDC 发布验收。
- 增加真实 GitHub Release 和 npm 包的独立安装验收脚本。

## 0.1.0 - 2026-09-25

- 初始化 TypeScript workspace 和 `agent-rule` CLI。
- 增加平台无关的项目检测与受管文件生成能力。
- 增加 Codex 适配器和 AgentRuleKit 插件骨架。
- 增加初始化、审查、文档影响和更新准备 Skills。
- 增加 Schemas、示例和 CI 骨架。
- 迁移 14 个规则包，共 116 份开发与技术文档规则。
- 归档 Codex、TRAE、Qoder 的 30 份适配器入口资料。
- 支持将本地工作区规则安装到 `.agent-rules/`，记录文件摘要并检测漂移。
- 增加规则包清单、依赖和本地链接 CI 校验，并在 Release 产物中记录可核查的 Git 来源提交。
- 首次发布 GitHub Release 与公开 npm 包 `agentrulekit@0.1.0`。
