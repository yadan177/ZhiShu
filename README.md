# AgentRuleKit（AI开发工具箱）

AgentRuleKit 是面向 AI 编程代理的平台无关工程规则与工作流分发系统。Codex 是第一个实现的适配器；当前源码也支持 Qoder、Cursor 和 WorkBuddy 的项目入口。

## 当前状态

CLI 和规则包的最新正式版本为 `0.1.5`；桌面应用的最新正式版本为 `1.1.0`。当前代码包含：

- 基于证据检测技术栈的 TypeScript 核心包。
- 支持 `detect`、`init`、`validate`、`check`、`diff`、`update` 和 `uninstall` 的 `agent-rule` CLI。
- Codex、Qoder、Cursor 共用 `AGENTS.md` 受控区块；WorkBuddy 使用 `.codebuddy/rules/agentrulekit.md` 薄入口。三家客户端已在 macOS 隔离 Go 项目完成基础读取验收；Cursor 与 `.cursor/rules/`、WorkBuddy 与 `CODEBUDDY.md` 及其他原生规则文件的共存也已只读验收。Qoder 原生规则共存与 Windows 客户端仍需验证。
- 包含四个初始 Skills 的 Codex 插件。
- 规则包、项目配置、锁文件和适配器 Schema。
- 已迁移的 14 个规则包，共 116 份开发与技术文档规则。
- 在 `adapters/` 维护平台入口资料；规则正文仍只在 `rulepacks/`。
- 将规则真实安装到业务工程，预览差异后再应用更新；发生受管文件漂移或未知文件碰撞时拒绝覆盖。
- GitHub Release 规则包下载与 SHA-256 验证、Codex 会话开始时每天至多一次的后台更新检查。
- 独立 npm CLI 构建、仓库插件市场入口和跨平台 CI 配置。
- macOS Apple Silicon 与 Windows x64 桌面安装包，可选择项目、技术栈和目标平台，预览后安装、更新或卸载规则；Windows 安装包已由 CI 构建，真实桌面交互仍待验收。

GitHub 仓库已公开；[桌面版 `1.1.0`](https://github.com/yadan177/AgentRuleKit/releases/tag/desktop-v1.1.0)、[`v0.1.5` 规则包 Release](https://github.com/yadan177/AgentRuleKit/releases/tag/v0.1.5) 和 [npm CLI `agentrulekit@0.1.5`](https://www.npmjs.com/package/agentrulekit) 已分别发布。Go、TypeScript、Unity 临时工程已从正式 npm 包通过公开规则包的同版本验收。已发布的 CLI 不支持多平台配置；当前源码的 Qoder、Cursor、WorkBuddy 基础读取已在 macOS 隔离项目验收，Cursor 和 WorkBuddy 的原生文件共存已做只读验收。Qoder 原生规则共存、Windows 客户端，以及 Codex 桌面端插件交互与 Hook 调度仍待验收。

## 业务项目如何使用

在个人电脑安装 CLI；Codex 插件可另行安装到个人 Codex 环境。规则本身安装在每个业务项目的 `.agent-rules/` 中并提交 Git：

```bash
npm install -g agentrulekit
agent-rule detect /absolute/path/to/project
agent-rule init /absolute/path/to/project
agent-rule validate /absolute/path/to/project
```

`init` 只在没有 `agent-rules.yaml` 的项目执行。它检测技术栈，从官方 GitHub Release 下载并校验规则包；已有 `AGENTS.md` 的非受管内容会保留。完整步骤见 [安装与更新](docs/installation.md)。

已发布桌面版 `1.1.0` 可多选 Codex、Qoder、Cursor、WorkBuddy，四个平台共用项目中的一套规则；当时均使用 `AGENTS.md`。当前源码已改为按平台生成入口：Codex、Qoder、Cursor 共用一个 `AGENTS.md` 受控区块；选择 WorkBuddy 时生成 `.codebuddy/rules/agentrulekit.md`，仅选 WorkBuddy 不新建 `AGENTS.md`。旧 WorkBuddy 项目可通过预览更新迁移。仓库源码中的 CLI 可用 `--targets codex,qoder,cursor,workbuddy` 指定；这些新行为尚未发布到 npm 或桌面安装包，正式 CLI `0.1.5` 不能管理桌面版创建的多平台配置。

更新分成三步：`check` 发现新版本，`diff` 让人审查，`update --apply` 才修改项目文件。自动检查仅提醒，不会自动应用。项目本地覆盖规则和未知文件受保护。

不再使用时，先运行 `agent-rule uninstall /absolute/path/to/project` 查看卸载摘要；如需逐行差异，加 `--details`。审查后运行 `agent-rule uninstall /absolute/path/to/project --apply` 卸载项目规则；项目本地文件会保留。

图形界面安装包见[桌面版 `1.1.0` Release](https://github.com/yadan177/AgentRuleKit/releases/tag/desktop-v1.1.0)，源码和构建方式见[桌面版说明](packages/desktop-app/README.md)。两个平台均需手动安装；安装包尚未签名，Mac 包尚未公证。

## 规则来源

迁移前的两个源目录已从当前工作树清理；如需追溯原文，可查看 Git 提交 `a7ac7b9`。当前安装和维护只使用 `rulepacks/` 中的规则正文，适配器入口在 `adapters/` 维护。

## 本地开发

环境要求：Node.js 22 或更高版本，以及 npm。

```bash
npm install
npm run check
node packages/cli/dist/index.js detect .
```

初始化一个临时或外部测试工程：

```bash
node packages/cli/dist/index.js init /absolute/path/to/project --source-workspace /absolute/path/to/AgentRuleKit
node packages/cli/dist/index.js validate /absolute/path/to/project
```

发布流程和仍需完成的验收见 [发布说明](docs/releasing.md)与[发布审查记录](docs/publication-review.md)。在没有审查受管文件范围前，不要对已有业务工程直接运行 `init`。

## 仓库结构

```text
packages/core/             平台无关核心逻辑
packages/cli/              agent-rule 命令行工具
packages/desktop-app/      桌面图形界面
adapters/                  平台入口与兼容性说明
plugins/agent-rule-kit/    Codex 插件与 Skills
rulepacks/                 权威规则包目标目录
schemas/                   版本化数据契约
docs/                      安装、发布与验收说明
```
