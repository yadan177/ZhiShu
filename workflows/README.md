# 平台无关工作流

[开发经验沉淀](evolution-capture.md) 是六个岗位捕获入口的唯一指引来源。运行 `node scripts/generate-evolution-skills.mjs` 生成各插件的独立交付 Skill，`--check` 检查漂移；共有 6 个岗位插件、48 个 Skills。

改进包数据与校验在 Core，CLI 负责保存或显式排队；桌面 `ImprovementOperations` 执行隔离副本、初稿 PR、Codex 独立审核、内容检查、只读复核和同 PR 更新。此目录维护可分发的捕获指引，不代表已存在通用工作流调度平台。项目规则、插件与技能仍按用户需要独立管理。
