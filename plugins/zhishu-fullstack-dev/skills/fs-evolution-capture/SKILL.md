---
name: fs-evolution-capture
description: 用户要求将开发、产品或设计中已经验证的可复用经验沉淀到智枢时，核对最新共享规则与 Skill，形成一个主题的多文件改进包；按用户授权保存草稿或排队创建 PR，交由独立 AI 审核同步和人工合并。
metadata:
  title: 开发经验沉淀
  version: "2.2.0"
  role: fullstack-dev
  rulepacks:
    - common
---

<!-- 由 workflows/evolution-capture.md 生成；修改来源后运行 scripts/generate-evolution-skills.mjs。 -->

# 开发经验沉淀

用户要求把刚才已经验证的规范、避坑经验、产品或设计纠偏沉淀到智枢时，使用本流程。仅适用于可复用经验；项目专属路径、客户信息和临时偏好留在当前项目，不能泛化成所有项目的硬约束。

## 形成一个主题的改进包

1. 核实本次发生的问题、有效做法、适用条件与依据。没有验证的建议明确标记，证据不足先补充，不把用户一次偏好包装成通用事实。
2. 读取智枢唯一上游 `yadan177/ZhiShu` 最新 `main`，在隔离副本核对现有规则、Skill、入口索引和说明。不得拿本地旧安装副本当最新规则，不修改业务项目的受管文件。可以只读 GitHub，或把该仓库克隆到临时目录。
3. 同一主题的相关规则和 Skill 一起形成实际修改。每条采用精确锚点与原始片段：`add-item` 新增、`update-item` 替换、`deprecate-item` 删除；替换/删除必须有 `beforeSnippet`。不要复制整篇，也不要只写问题与改进建议。初稿中尚未支持的新文档、索引补全写入 `problem` 的明确要求，由独立审核器在同一个 PR 补齐。
4. 去掉凭据、客户信息、私有域名、业务代码与本机绝对路径。每个目标文件使用当前完整原文的 SHA-256，格式 `sha256:<64 位小写十六进制>`。同文件的多条修改都引用该原始文件摘要，按数组顺序应用；不同主题分包。

## JSON 与提交

JSON 使用如下字段；不要填写系统状态、PR、审核结果或自动授权字段：

```json
{
  "title": "一个主题的标题",
  "problem": "原来哪里不足、为什么修改、适用范围以及关联同步要求",
  "evidence": [{"sourceLabel": "本次开发实测", "summary": "脱敏的触发场景、纠正依据和验证结果"}],
  "changes": [{
    "targetPath": "rulepacks/common/entry.md",
    "targetKind": "rule",
    "operation": "add-item",
    "anchorHeading": "从当前原文读取的精确标题",
    "afterSnippet": "实际修改后的条目",
    "targetBaseDigest": "sha256:<当前完整文件的摘要>"
  }]
}
```

`targetKind` 为 `rule` 或 `skill`；Skill 路径为 `plugins/<插件>/skills/<技能>/SKILL.md`。证据可选 HTTPS `url`。上例的锚点、条目和摘要必须替换成核实过的内容。

- 用户要求“沉淀并提交改进 PR”时，运行 `zhishu evolve propose --from-json <文件.json> --submit-pr`。该参数授权客户端处理此包的 PR；JSON 自带字段不会触发提交。客户端打开后建立包含实际差异的 Draft PR，再启动独立 AI 会话审核补齐、自动检查和只读复核，更新同一分支与 PR。
- 用户只要求记入收件箱或尚未授权 PR 时，省略 `--submit-pr`，保存待提交草稿；可以在客户端逐包启动。
- 先通过 `zhishu evolve help` 核对是否支持新命令；CLI 缺失或不支持 `evolve propose` 时交付 JSON，说明尚未入箱，用户可在“规则进化 → 导入改进包”导入。检查失败、GitHub 未登录或模型不可用时如实说明；不要自行安装 CLI、变更认证或绕过审核。
- 同一内容重复投递返回原改进包，不自动重启或重复建 PR。失败后在客户端查看报告、补充依据或修正副本，再明确重试；不能重复调用提交来掩盖未知结果。

## 交付边界

返回命令实际结果、改进包 ID、修改文件和下一步。命令成功仅表示保存或排队；尚未观察到 PR 就不能宣称已创建，审核建议不等于自动检查或 GitHub CI 通过。最终由用户看过后合并 `main`；发布正式版本后，各项目自行审阅更新。不得自动合并、发布或更新项目，也不得把旧版“已写入本地”记录自动重新提交。
