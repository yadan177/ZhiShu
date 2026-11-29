# WorkBuddy 项目规则入口

WorkBuddy 可读取项目级规则。当前源码选择 WorkBuddy 后，AgentRuleKit 生成 `.codebuddy/rules/agentrulekit.md` 薄入口，指向项目中唯一的一份 `.agent-rules/` 规则。仅选择 WorkBuddy 不新建 `AGENTS.md`；与 Codex、Qoder 或 Cursor 组合时同时生成 `AGENTS.md` 受控区块。已有 `CODEBUDDY.md` 和 `.codebuddy/` 中其他文件原地保留。

已发布桌面版 `1.1.0` 仍使用共享 `AGENTS.md`；升级后的当前源码会通过更新预览迁移旧项目。macOS WorkBuddy `5.6.2` 已在隔离 Go 项目读取薄入口、项目覆盖规则、通用入口和 Go 开发入口；另一次只读任务同时识别了已有 `CODEBUDDY.md`、`.codebuddy/rules/custom.md` 与 AgentRuleKit 薄入口。Windows 客户端行为仍待验收。

此入口适用于 WorkBuddy 的本地项目代码开发场景；云端项目指令属于另一套配置，不由本工具写入。

依据：[腾讯记忆文件文档](https://cloud.tencent.com/document/product/1831/137011)。
