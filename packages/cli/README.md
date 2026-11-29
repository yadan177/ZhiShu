# 智枢 CLI（zhishu）

`zhishu`（`2.2.0`）是 **智枢（ZhiShu）** 的命令行工具，负责为多技术栈 / 多岗位项目检测、安装、检查、差异更新、中断恢复和安全卸载共享 AI 工程规则，并提供 `zhishu evolve` 规则自动进化子命令与智枢桌面端协同。规则正文固定在各项目 Git 的 `.agent-rules/` 与共享 `AGENTS.md` 受控区块中，不绑定单一编辑器。完整产品定位见 [智枢产品需求文档](../../项目文档/产品文档/智枢-产品需求文档.md)。

环境要求：Node.js 22 或更高版本；默认远程源需要访问 GitHub Release，已有依赖与本地 `--source-workspace` 规则源可离线操作。

## 首次安装与校验

```bash
npm install -g https://github.com/yadan177/ZhiShu/releases/download/v2.2.0/zhishu-2.2.0.tgz
zhishu detect /absolute/path/to/project
zhishu init /absolute/path/to/project --targets codex,antigravity,trae --rulepacks common,typescript,ui-design
zhishu validate /absolute/path/to/project
```

`init` 从正式 GitHub Release 下载规则包并校验 SHA-256（或通过 `--source-workspace` 指定本地规则仓库），生成 `.agent-rules/`、`agent-rules.yaml`、`.agent-rules.lock.json` 与 `AGENTS.md` 受控入口；遇到未知文件碰撞或受管漂移立即停止，不静默覆盖。

## 审查更新、中断恢复与卸载

```bash
zhishu check /absolute/path/to/project
zhishu diff /absolute/path/to/project
zhishu update /absolute/path/to/project --apply
zhishu recover /absolute/path/to/project --apply
zhishu uninstall /absolute/path/to/project --details
zhishu uninstall /absolute/path/to/project --apply
```

`check`、`diff` 与不带 `--apply` 的 `update` / `uninstall` / `recover` 均只读预览；`.agent-rules/overrides.md` 与项目非受管文件始终保留。

## 规则进化（`zhishu evolve`）

`propose/packages` 包含在 `2.2.0` CLI 安装包中。上方命令安装 GitHub Release 的正式包；npm registry 为独立发布渠道，仅在 `npm view zhishu@2.2.0 version` 返回对应版本后使用 `npm install -g zhishu@2.2.0`。源码验收可运行 `npm run build` 后使用 `node packages/cli/dist/index.js evolve ...`。既有已安装 CLI 需显式更新；客户端也可导入 JSON。

```bash
# 一个主题包含多个规则 / Skill 的实际修改
zhishu evolve propose --from-json /path/to/improvement.json
# 显式排队创建初稿 PR、独立 AI 审核并更新同一 PR
zhishu evolve propose --from-json /path/to/improvement.json --submit-pr
zhishu evolve packages --json
```

输入为 `title`、`problem`、`evidence` 与 `changes[]`，见 [改进包契约](../../schemas/improvement.schema.json) 和 [统一捕获工作流](../../workflows/evolution-capture.md)。每条修改含真实目标、精确锚点和前后片段；运行成功仅表示保存或排队。客户端打开后执行审核，需 Git / 已登录的 `gh` / 可用的 Codex CLI；不会自动合并或发布。未加 `--submit-pr` 保持草稿；导入文件的伪造状态或授权不会触发提交。

旧版原子提案的 `capture/list/scan-overrides/recheck/preview/apply/reject/reopen/export` 保留供开发诊断，客户端历史记录只读。当前无 `source`、`asset`、`evolve watch` 或强制修复命令。模型结论、本地内容检查、GitHub CI、人工合并与正式发布分别确认。

完整说明见 [安装与更新指南](../../项目文档/技术文档/安装与更新指南.md)。源码与问题反馈：[ZhiShu](https://github.com/yadan177/ZhiShu)。
