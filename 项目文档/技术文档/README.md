# 智枢技术文档索引

本目录维护 **智枢（ZhiShu）** 的工程事实、架构总览、安装与发布操作以及规则资产合规索引。2026-11-29 源码基线：Core / CLI / 规则包 / 岗位插件 `2.2.0`，桌面端 `2.3.2`。产品边界与改版验收维护于 [产品文档](../产品文档/智枢-产品需求文档.md)，设计记录维护于 [生态调研与架构设计](../产品文档/智枢-生态调研与架构设计.md)。

## 按读者任务导航

| 读者任务 | 建议阅读路径 |
|---|---|
| 第一次了解仓库架构与运行方式 | [01 - 技术总览](./01-技术总览.md) → [安装与更新指南](./安装与更新指南.md) |
| 了解业务项目规则安装、更新、恢复与卸载 | [安装与更新指南](./安装与更新指南.md) → [01 - 技术总览（核心链路与契约）](./01-技术总览.md#四核心链路与关键符号) |
| 了解桌面端插件与技能的用户环境安装机制 | [用户环境资产安装机制](./用户环境资产安装机制.md) → [01 - 技术总览（桌面端主进程与 IPC）](./01-技术总览.md#2-桌面应用packagesdesktop-app) |
| 维护或选装 UI 设计规则与设计文档 | [UI 设计规则说明](./UI设计规则说明.md) → [生态调研与架构设计（Figma 设计契约）](../产品文档/智枢-生态调研与架构设计.md) |
| 发布 CLI、规则包或桌面应用新版本 | [版本发布指南](./版本发布指南.md) → [CHANGELOG.md](../../CHANGELOG.md) |
| 维护阿里云国内更新站点 | [版本发布指南：阿里云国内下载站点](./版本发布指南.md#31-阿里云国内下载站点) |
| 复核规则包内容来源与权利依据 | [内容权利复核表](./内容权利复核表.md) → [规则包内容来源清单](./规则包内容来源清单.md)（自动生成） |

## 现有文档清单

| 文档 | 说明 | 状态 | 维护方式 / 负责人 |
|---|---|---|---|
| [01-技术总览.md](./01-技术总览.md) | 当前源码基线架构、运行单元、核心链路、关键符号、契约与本地验证入口 | 有效 | 仓库所有者 |
| [安装与更新指南.md](./安装与更新指南.md) | 业务项目接入、检测、初始化、差异更新、中断恢复、安全卸载与本地离线试用 | 有效 | 仓库所有者 |
| [用户环境资产安装机制.md](./用户环境资产安装机制.md) | 桌面版 `2.3.2` 的本机导入快照、跨工具插件与技能、MCP 配置、接管及冲突恢复 | 有效 | 仓库所有者 |
| [UI设计规则说明.md](./UI设计规则说明.md) | UI 规则范围、界面清单与画布编号契约、设计基础覆盖及自动/人工核对边界 | 有效 | 仓库所有者 |
| [版本发布指南.md](./版本发布指南.md) | 规则包 + npm CLI 与桌面应用双轨发布流程、门禁脚本与许可打包策略 | 有效 | 仓库所有者 |
| [内容权利复核表.md](./内容权利复核表.md) | 20 个规则包及历史副本的内容权属人工复核台账（待持续补录） | 有效 | 仓库所有者（人工复核） |
| [规则包内容来源清单.md](./规则包内容来源清单.md) | 20 个规则包、158 份规则文档的规范化文本 SHA-256 与来源线索索引 | 自动生成 | 由 [generate-provenance-inventory.mjs](../../scripts/generate-provenance-inventory.mjs) 生成，禁止手改 |

## 模块—源码—文档—验证覆盖矩阵

本次验证环境为 macOS、Node.js `24.14.0`、npm `11.9.0`。自动化检查与类型检查通过不等于宿主加载或真实任务验收；插件宿主集成项未设置 `ZHISHU_CODEX_CLI` 时显式跳过。本次已同步 Figma 并在隔离 Electron 环境执行三项交互验证；真实 PR #40 创建、两轮模型审核、隔离 Codex 插件安装及更新已验证；Windows 实机与其他宿主任务效果尚未验收，详见技术总览第八节。

| 模块 / 资产 | 关键入口与实现 | 关联技术文档 | 验证方式与现状 |
|---|---|---|---|
| 核心引擎 `@zhishu/core`（`2.2.0`） | [packages/core/src/index.ts](../../packages/core/src/index.ts)（`detect` / `adapter` / `project` / `release` / `assets` / `user-assets` / `mcp` / `sources` / `evolution` / `improvements`） | [01-技术总览](./01-技术总览.md)、[安装与更新指南](./安装与更新指南.md)、[用户环境资产安装机制](./用户环境资产安装机制.md) | `npm run check`（`node:test` 单测 + `tsc`）已通过 |
| 命令行 `zhishu`（`2.2.0`） | [packages/cli/src/index.ts](../../packages/cli/src/index.ts)（`esbuild` 打包至 `dist/index.js`，含 `evolve` 进化子命令） | [01-技术总览](./01-技术总览.md)、[安装与更新指南](./安装与更新指南.md) | `npm run check`（含 CLI / 进化 / 远程 / 打包安装 E2E 测试）已通过 |
| 桌面应用 `zhishu-desktop`（`2.3.2`） | [packages/desktop-app/electron/main.ts](../../packages/desktop-app/electron/main.ts)、[preload.ts](../../packages/desktop-app/electron/preload.ts)、[improvement-operations.ts](../../packages/desktop-app/electron/improvement-operations.ts)、[src/App.tsx](../../packages/desktop-app/src/App.tsx)、[src/EvolutionPage.tsx](../../packages/desktop-app/src/EvolutionPage.tsx) | [01-技术总览](./01-技术总览.md)、[用户环境资产安装机制](./用户环境资产安装机制.md)、[桌面版说明](../../packages/desktop-app/README.md) | `typecheck` 与 `test` 通过；默认跳过项已用真实 Codex CLI 在隔离目录单独通过，桌面交互已验证；Windows 实机待验收 |
| 国内软件更新通道 | [Nginx 配置](../../packages/desktop-app/deploy/aliyun-downloads/) | [版本发布指南](./版本发布指南.md#31-阿里云国内下载站点) | HTTPS、完整下载与正式摘要一致、Range、并发上限及原网站基线已实测；国内清单/下载与同版本回退由客户端和发布工具测试覆盖，发布后另行实测 |
| Codex 与共享入口适配器 `@zhishu/adapter-codex` | [adapters/codex/src/index.ts](../../adapters/codex/src/index.ts)、[adapters/codex/user-assets.ts](../../adapters/codex/user-assets.ts)、[adapters/codex/adapter.json](../../adapters/codex/adapter.json) | [01-技术总览](./01-技术总览.md)、[用户环境资产安装机制](./用户环境资产安装机制.md) | `npm run check` 覆盖 `AGENTS.md` 渲染与模拟宿主测试；Codex 桌面端插件交互待验收 |
| 其他平台适配器（`antigravity` / `traework` / `cursor` / `qoder` / `workbuddy`） | [adapters/antigravity/user-assets.ts](../../adapters/antigravity/user-assets.ts)、[adapters/traework/user-assets.ts](../../adapters/traework/user-assets.ts)、[adapters/traework/product-design.ts](../../adapters/traework/product-design.ts)、各目录 `README.md` | [01-技术总览](./01-技术总览.md)、[用户环境资产安装机制](./用户环境资产安装机制.md) | 自动化覆盖跨工具文件交付与入口生成；TraeWork 仅支持 Skill，MCP 仅交付 Codex / Antigravity；真实客户端任务仍需分别验收 |
| 权威底层规则库 `rulepacks/` | [rulepacks/README.md](../../rulepacks/README.md)（20 包 / 158 份 Markdown） | [UI设计规则说明](./UI设计规则说明.md)、[内容权利复核表](./内容权利复核表.md)、[规则包内容来源清单](./规则包内容来源清单.md) | `validate-rulepacks.mjs`、`generate-provenance-inventory.mjs --check`、`check-rule-docs.sh` 均已通过 |
| 数据契约与自动化脚本 | [schemas/](../../schemas/)（9 套 JSON Schema：`adapter`、`asset`、`evolution`、`improvement`、`mcp`、`project-config`、`project-lock`、`rulepack`、`source`）、[scripts/](../../scripts/) | [01-技术总览](./01-技术总览.md)、[版本发布指南](./版本发布指南.md) | `scripts/tests/*.test.mjs` 覆盖发布门禁、清单、进化 CLI E2E、一致性总门禁与 E2E 校验 |
| 岗位插件与技能库 `plugins/` | [plugins/README.md](../../plugins/README.md)（6 岗位插件 / 48 Skills） | [用户环境资产安装机制](./用户环境资产安装机制.md)、[01-技术总览](./01-技术总览.md) | 资产结构校验与隔离安装测试通过；插件/技能资产存在及安装成功不等于全部岗位场景任务已验收 |
| 开发经验指引 `workflows/` | [workflows/evolution-capture.md](../../workflows/evolution-capture.md)、[生成器](../../scripts/generate-evolution-skills.mjs) | [智枢-产品需求文档](../产品文档/智枢-产品需求文档.md) | 六岗位沉淀入口同源生成，漂移检查通过；实际执行器在桌面主进程，不宣称通用编排平台 |
