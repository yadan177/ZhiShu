# 智枢（ZhiShu）

智枢定位为独立于任何 AI 编程 IDE 的多项目产品：智枢装在用户电脑上，管理多个项目及各自的规则。通用插件和 Skills 分别交付到所选 IDE 的个人环境，一次安装可在该 IDE 的多个项目中调用；智枢本身不安装进 IDE。桌面应用同时管理插件与技能，CLI 管理项目规则。产品方向是以产品规划、UI 设计、前端、后端、Unity 等场景插件为主要使用入口。Codex 是首个规则入口实现目标；桌面项目目标工具为 Codex、Antigravity、TRAE，Core / CLI 继续兼容 Qoder、Cursor、WorkBuddy 的共享 `AGENTS.md` 入口，后三者的实际客户端加载仍待验收。

## 产品结构

- **规则**定义企业和项目应遵守的要求；通用基线、企业规则和项目覆盖需要可审查地组合。
- **Skills**定义完成一类任务的流程；通用流程应读取当前项目生效的规则，不复制规则正文。
- **能力插件**是用户主要选择的场景能力，可组合多个 Skills、工具连接和交接产物；不同企业和项目的配置、权限仍需分别管理。
- **IDE 适配器**负责把选定资产交付到各工具。当前支持 Codex／Antigravity 的插件、Skill 与 MCP 配置交付，TraeWork 的独立 Skill 与 Product Design 0.1.56 入口 Skill 交付，以及通用目录的独立 Skill 安装。具体支持范围与客户端验收分开记录，见 [用户环境资产安装机制](项目文档/技术文档/用户环境资产安装机制.md)。

智枢的“插件与技能”模块允许用户按需要自由选择，安装到 Codex、TraeWork 等目标软件的用户环境；不按项目技术栈分组安装，也不设置项目级绑定或启用开关。每个软件的安装、更新和卸载分别记录；项目页继续管理各项目的规则。产品边界、当前实现与改版验收见 [智枢产品需求文档](项目文档/产品文档/智枢-产品需求文档.md) 与 [生态调研与架构设计](项目文档/产品文档/智枢-生态调研与架构设计.md)。

本次改版已确认使用唯一智枢规则库，不做旧配置迁移；页面收敛、沉淀提示词及贡献回流细则见 [统一规则库方案](项目文档/产品文档/智枢-统一规则库方案.md)。三项对应规则 / 插件 / CLI `2.2.0` 与桌面 `2.3.2`；Core / CLI 的本地来源输入保留用于开发验证。

## 当前状态

当前版本基线（2026-12-02）：规则包、Core、CLI 与官方岗位插件为 `2.2.0`（标签 `v2.2.0`）；桌面应用为 `2.4.2`（标签 `desktop-v2.4.2`）。本轮完成双模外观体系、68px 窄轨五导航、内置人机双读产品文档中心、官方岗位插件批量一键更新、MCP `Streamable HTTP` 多认证与双源只读探测，以及 M0–M4 五大工作台重构，`2.4.1`–`2.4.2` 进一步修复 Antigravity 宿主插件 MCP 探测兼容、外部 MCP 折叠分组视图、全局焦点环裁切与「沉淀指引」弹窗高度及进化页搜索框对齐；已有多文件改进包、独立 Codex 审核与同 PR 更新继续保留。当前代码包含：

- 基于证据检测技术栈、多岗位规则包组合、MCP 双源探测/连接测试与规则自动进化引擎的 TypeScript 核心包（`@zhishu/core`）。
- 支持 `detect`、`init`（含 `--rulepacks` 与 6 平台 `--targets`）、`validate`、`check`、`diff`、`update`、`recover`、`uninstall` 和 `evolve` 的 `zhishu` CLI。当前改进包入口为 `propose` / `packages`；旧原子提案的 `capture` / `list` / `scan-overrides` / `recheck` / `preview` / `apply --apply` / `reject` / `reopen` / `export` 保留供开发诊断。全量 Agent-Friendly CLI 与智枢自身 MCP Server 规划在 `v3.0`。
- 管理共享 `AGENTS.md` 受控区块的 Codex、Antigravity、TRAE、Qoder、Cursor 和 WorkBuddy 项目入口（其中 Qoder、Cursor、WorkBuddy 的实际客户端加载仍待验收）。
- 智枢桌面端采用浅/深/跟随系统双模外观与 68px 窄轨五导航（总览、项目、能力、终端、进化）+ 底栏帮助更新浮层、`⌘K` 全局命令面板与内置人机双读产品文档中心（含独立副窗与 `~/.zhishu/docs/llms.txt` 只读同步）。「项目」以主从分栏合并项目列表与项目规则配置，固定使用唯一规则库；「能力」提供 2×3 六大岗位插件网格、官方插件批量一键更新（漂移隔离 + 部分失败重试）及 `stdio` / `Streamable HTTP` 多认证 MCP；「终端」采用单选 Toggle 与单终端批量更新；「进化」展示 5 阶段推进轨道、双阶段 AI 审核、4 项自动检查并更新同一 Draft PR，人工审阅合并。
- 本机插件/Skill 只读快照导入与跨工具用户环境同步（Antigravity、OpenAI Codex、TraeWork 与通用目录 `~/.agents/skills`）；Product Design 0.1.56 可适配为 TraeWork Skill 包。详见 [用户环境资产安装机制](项目文档/技术文档/用户环境资产安装机制.md)。
- 规则包、项目配置、锁文件、资产、旧原子进化提案、多文件改进包、MCP、来源与适配器 9 套 JSON Schema；改进包契约见 [improvement.schema.json](schemas/improvement.schema.json)。
- 20 个规则包、158 份规则文档（含跨设备 XR 空间 UI 布局规范与 Unity XR 空间 UI 实现规则），以及 `plugins/` 下 6 大官方岗位插件（共 48 个 Skills：产品经理、UI 设计师、三维设计师、技术美术 TA、Unity 开发工程师、全栈开发工程师，含六岗位统一开发经验沉淀入口）；UI 规则说明见 [UI 设计规则说明](项目文档/技术文档/UI设计规则说明.md)。
- 在 `adapters/` 维护平台入口资料；规则正文仍只在 `rulepacks/`。
- 将规则真实安装到业务工程，预览差异后再应用更新；发生受管文件漂移或未知文件碰撞时拒绝覆盖。
- 同一 GitHub Release 分发规则与岗位插件，SHA-256 和来源提交校验后供差异预览与确认更新；PR 合并与正式发布分别查询。跨文件一致性由 `npm run check` 覆盖。
- macOS Apple Silicon 与 Windows x64 桌面安装包，可选择项目、规则包组合与目标平台，预览后安装、更新或卸载规则；Windows 安装包由 GitHub Actions 构建，真实桌面交互仍待持续验收。

版本入口：[桌面版 `2.4.2`](https://github.com/yadan177/ZhiShu/releases/tag/desktop-v2.4.2) 与 [`v2.2.0` 规则、插件与 CLI Release](https://github.com/yadan177/ZhiShu/releases/tag/v2.2.0)（实际发布状态以 Release 为准，历史版本见 [CHANGELOG.md](CHANGELOG.md)）。Qoder、Cursor、WorkBuddy 的实际客户端加载、Windows 实机交互及 TraeWork 客户端识别仍待验收；Codex 适配器尚未实现 Commands / Hooks 交付。

## 业务项目如何使用

在个人电脑安装桌面应用或 CLI。规则本身安装在每个业务项目的 `.agent-rules/` 中并提交 Git：

```bash
npm install -g https://github.com/yadan177/ZhiShu/releases/download/v2.2.0/zhishu-2.2.0.tgz
zhishu detect /absolute/path/to/project
zhishu init /absolute/path/to/project
zhishu validate /absolute/path/to/project
```

`init` 只在没有 `agent-rules.yaml` 的项目执行。它检测技术栈，从官方 GitHub Release 下载并校验规则包；已有 `AGENTS.md` 的非受管内容会保留。完整步骤见 [安装与更新指南](项目文档/技术文档/安装与更新指南.md)。

桌面版 `2.4.2` 在「项目」主从分栏工作台中添加并选择项目，支持按岗位组合 20 个底层规则包；全栈开发与文档规则按 JS/TS、Go、Java、Python 四项成套选择，目标工具可多选 OpenAI Codex、Antigravity、TRAE。所有所选平台共用项目中的一套 `.agent-rules/` 规则和一个 `AGENTS.md` 受控入口；在「进化」审阅多文件改进包、5 阶段轨道、两轮 AI 报告、自动检查和同一 PR；旧已写入记录只读。CLI 保留六平台 `--targets`、`--rulepacks` 与 `evolve` 命令。

更新分成三步：`check` 发现新版本，`diff` 展示变更供人审查，`update --apply` 才修改项目文件。桌面版通过「查看变更 → 确认安装 / 确认更新」完成审查写入；项目本地覆盖规则和未知文件受保护。

不再使用时，先运行 `zhishu uninstall /absolute/path/to/project` 查看卸载摘要；如需逐行差异，加 `--details`。审查后运行 `zhishu uninstall /absolute/path/to/project --apply` 卸载项目规则；项目本地文件会保留。

图形界面安装包入口见 [桌面版 `2.4.2` Release](https://github.com/yadan177/ZhiShu/releases/tag/desktop-v2.4.2)，国内更新通道见 [安装指南](项目文档/技术文档/安装与更新指南.md)（桌面 `2.3.2` 起应用内优先国内通道，失败回退 GitHub；每次发布后需按发布指南同步国内站）。源码和构建方式见 [桌面版说明](packages/desktop-app/README.md)。首次安装使用 DMG / EXE；应用内支持下载、摘要校验与确认安装。默认 macOS 构建执行 ad-hoc 重签，未配置 Developer ID 签名与公证；正式 Windows 签名更新链仅在满足配置条件时启用。

## 规则来源

迁移前的两个源目录已从当前工作树清理；如需追溯原文，可查看 Git 提交 `a7ac7b9`。当前安装和维护只使用 `rulepacks/` 中的规则正文，适配器入口在 `adapters/` 维护。

## 本地开发

环境要求：Node.js 22 或更高版本，以及 npm。

```bash
npm install
npm run check
node packages/cli/dist/index.js detect .
```

CLI 与桌面端分别启动；桌面开发脚本先构建再运行 Electron：

```bash
npm run typecheck
npm run typecheck --workspace zhishu-desktop
ZHISHU_DEV_PROFILE=/tmp/zhishu-dev npm run dev --workspace zhishu-desktop
```

`ZHISHU_DEV_PROFILE` 隔离应用元数据及 AI 工具用户环境；项目规则仍写入界面实际选择的项目目录，开发验证应选择临时项目。

初始化一个临时或外部测试工程：

```bash
node packages/cli/dist/index.js init /absolute/path/to/project --source-workspace /absolute/path/to/ZhiShu
node packages/cli/dist/index.js validate /absolute/path/to/project
```

完整架构、模块职责与本地验证入口见 [技术文档索引](项目文档/技术文档/README.md) 与 [技术总览](项目文档/技术文档/01-技术总览.md)；发布流程见 [版本发布指南](项目文档/技术文档/版本发布指南.md)，并行开发和分支清理见[源码分支与工作树维护](项目文档/技术文档/版本发布指南.md#5-源码分支与工作树维护)，内容复核见 [内容权利复核表](项目文档/技术文档/内容权利复核表.md)。在没有审查受管文件范围前，不要对已有业务工程直接运行 `init`。

## 仓库结构

```text
packages/core/             平台无关核心逻辑
packages/cli/              zhishu 命令行工具
packages/desktop-app/      桌面图形界面
adapters/                  平台入口与兼容性说明
plugins/                  已内置的 6 个岗位插件与 48 个 Skills
rulepacks/                 权威规则包目标目录
workflows/                 六岗位共用的开发经验沉淀指引与生成来源
schemas/                   版本化数据契约
项目文档/                  产品文档（PRD、架构调研、结构图）与技术文档（安装、发布、规则与权利复核）
```
