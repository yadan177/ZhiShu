# 智枢规则、插件与 CLI 2.2.0

配套桌面版本为 `2.3` 系列，当前推荐补丁 `2.3.1`，在独立桌面 Release 下载。

## 主要变化

- 统一智枢规则库；项目规则独立锁定正式版本，保留本地覆盖，不迁移旧来源配置。
- 规则进化以现有规则的不足、完善方案、依据和具体修改组织一个主题的多文件 PR。AI 核对关联规则、Skills、入口与文档，独立只读复核后交由用户审阅合并。合并、发布与本地更新分别记录。
- CLI 新增 `evolve propose` / `packages`；六岗位统一沉淀入口，共 6 个插件、48 个 Skills。
- 补齐界面清单与稳定编号、设计基础覆盖，以及 Page / Section / 画板命名规则；关联执行 Skill、索引和说明同步。
- 规则与插件从同一内容 Release 分发，下载校验 SHA-256 与来源提交，安装更新仍需审阅差异。

## 安装包

- `zhishu-rulepacks.tar.gz`：项目规则，附带许可与版本/来源清单。
- `zhishu-plugins.tar.gz`：岗位插件，附带许可与同版本来源清单。
- `zhishu-2.2.0.tgz`：CLI，可执行 `npm install -g https://github.com/yadan177/ZhiShu/releases/download/v2.2.0/zhishu-2.2.0.tgz` 安装，要求 Node.js 22 或更新版本。
- `SHA256SUMS.txt`：以上三个文件的 SHA-256。

npm registry 为独立渠道，不以 GitHub Release 成功推断 npm 发布成功；只有 `npm view zhishu@2.2.0 version` 返回对应版本后才使用 `npm install -g zhishu@2.2.0`。

更新前审阅 `zhishu check` 与 `zhishu diff`，确认后执行 `zhishu update --apply`。旧安装不会因 PR 合并自动更新。
