# Codex 适配器

Codex 规则入口适配器管理目标工程 `AGENTS.md` 中带边界标记的受控区块。智枢本身独立运行；岗位插件与独立 Skills 作为用户环境资产交付，当前资产源维护于 `plugins/`。定位与资产划分见 [智枢产品需求文档](../../项目文档/产品文档/智枢-产品需求文档.md)。

`src/index.ts` 提供共享 `AGENTS.md` 的 `TargetAdapter` 实现：入口文件、区块边界、入口渲染及兼容平台列表。Codex、Antigravity、TRAE、Qoder、Cursor、WorkBuddy 使用同一入口；规则正文统一来自 `rulepacks/`。

适配器保留智枢受控区块之外的全部内容，其中 Qoder、Cursor、WorkBuddy 的真实客户端加载仍待验收。`user-assets.ts` 提供 CLI 探测、`skills/list` 只读发现、原生插件个人市场操作与 MCP 配置路径；MCP 配置合并由 Core 的 `McpConfigEngine` 执行。Commands / Hooks 交付尚未实现，支持范围见 [用户环境资产安装机制](../../项目文档/技术文档/用户环境资产安装机制.md)。
