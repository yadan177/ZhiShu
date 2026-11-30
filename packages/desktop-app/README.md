# 智枢桌面版（ZhiShu Desktop）

当前包版本 **`2.3.3`**，本版本已落实单一规则库、AI 工具单选及多文件规则进化。左侧为「我的项目」「插件与技能」「AI 工具」「规则进化」四个模块；项目规则、本地导入记录分别为独立子页。

`2.3.3` 已将全栈开发与文档规则合成四个安装选项，项目目标工具收敛为 Codex、Antigravity、TRAE；旧配置与 CLI 兼容边界见 [安装与更新指南](../../项目文档/技术文档/安装与更新指南.md)。

## 核心能力

- 项目规则固定使用智枢规则库，独立选择规则包、目标工具与正式版本，预览差异后安装或更新；项目覆盖和未知文件保护保留。
- 插件与技能保留 6 个官方岗位插件 / 48 Skills、文件导入、导入记录、受支持的 ZIP 导出以及飞书 / 自定义 MCP。
- AI 工具采用单选 Toggle，进入默认第一项；清单、计数、异常与旧资产接管仅属于当前工具，刷新保留选择。
- 规则进化按一个主题展示多文件改进包，显式授权后提交 Draft PR，独立 Codex 会话审核与关联同步、自动内容检查、只读复核后更新同一 PR；保留人工审阅合并。支持补充要求、取消、重试、重新取 main、查询合并与发布状态及旧记录只读。
- 客户端已移除官方文档巡检、巡检设置与覆盖扫描入口。审核需可用 Codex CLI，远端操作需本机 Git / 已登录的 GitHub CLI；模型和认证失败保留材料。发布归属按正式规则包、插件包的来源提交分别核对，项目规则与工具中的安装内容仍需各自审阅更新。
- 应用内更新、受管文件冲突检查、事务恢复与预览确认机制保持有效。旧配置迁移不在本次范围。

## 开发与打包

在仓库根目录运行：

```bash
npm install
npm run typecheck --workspace zhishu-desktop
npm test --workspace zhishu-desktop
npm run pack:mac --workspace zhishu-desktop
npm run pack:win --workspace zhishu-desktop
```

本机构建输出 `packages/desktop-app/release/ZhiShu-Desktop-2.3.3-macOS-arm64.dmg` 或 `packages/desktop-app/release/ZhiShu-Desktop-2.3.3-Windows-x64.exe`。开发期可通过 `ZHISHU_DEV_PROFILE=/tmp/zhishu-dev npm run dev --workspace zhishu-desktop` 隔离应用数据与工具用户环境；项目规则仍写入实际选择的项目目录，验证时应选择临时项目。该命令先构建，再启动 Electron。

默认 macOS 构建由 `after-pack-mac-sign.cjs` 执行 ad-hoc 重签，尚未配置 Developer ID 签名与公证；Windows 正式签名更新链由独立配置控制。Windows 实机交互、TraeWork 本地技能识别与 Core / CLI 兼容的 Qoder / Cursor / WorkBuddy 规则客户端加载仍待持续实测验收。本次验证范围与未验证项见 [统一规则库方案](../../项目文档/产品文档/智枢-统一规则库方案.md)。
