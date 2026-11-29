# 智枢岗位插件：产品经理（`zhishu-product-pm`）

- 适用角色：产品经理、策划、项目负责人（覆盖 2D 多端软件与 VR/MR/AR 空间计算产品）。
- 关联底层规则：`common`、`product-pm`、`xr-common`（执行时自动读取目标项目 `.agent-rules/` 中已生效版本，不复制规则正文）。
- 设计交付衔接：`pm-product-structure` 与 `pm-prd-authoring` 在需要 UI 设计时补充或引用同一界面清单，清单统一维护编号，结构图保留用户视角名称；画布与交付说明引用编号，不逐字段或按钮新增界面。
- 包含技能（9 个）：
  1. `pm-requirement-research` — 需求调研与竞品分析
  2. `pm-product-structure` — 产品结构图生成
  3. `pm-flowchart-swimlane` — 业务流程图与泳道图生成
  4. `pm-prd-authoring` — PRD 需求文档编写
  5. `pm-xr-blindspot-audit` — 需求自检与 XR 盲区排查
  6. `pm-release-acceptance` — 版本验收清单生成
  7. `pm-meeting-to-tasks` — 会议纪要转待办
  8. `pm-xr-spatial-ui-plan` — XR 空间界面规划
  9. `pm-evolution-capture` — 开发经验沉淀
