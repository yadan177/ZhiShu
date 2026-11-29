# 智枢岗位插件：UI 设计师（`zhishu-ui-design`）

- 适用角色：UI 设计师、交互设计师、体验设计师、设计系统维护者（覆盖 2D 与 XR 空间界面）。
- 关联底层规则：`common`、`ui-design`、`project-docs/ui-design`、`xr-common`（执行时动态读取目标项目 `.agent-rules/`，不复制规则正文）。
- 设计交付衔接：需求与线框 Skill 沿用唯一界面清单；设计系统 Skill 核对 Logo、颜色、文字与控件覆盖；交付 Skill 核对 Page、Section、画板和清单编号。既有约定与明确迁移决定按项目规则处理。
- 自动检查边界：配套 `figma-audit.js` 已检查 Page / Section / 画板命名、布局、组件与变量引用；基础内容覆盖、页面头内容和界面清单映射仍须人工核对。单独安装其他 Skill 时，不假定该脚本已随之提供。
- 包含技能（8 个）：
  1. `ui-requirement-states` — 界面需求与状态梳理
  2. `ui-wireframe-layout` — 交互线框与布局方案
  3. `ui-design-system-setup` — 视觉风格与设计系统搭建
  4. `ui-xr-spatial-audit` — XR 空间界面规范检查
  5. `ui-handoff-checklist` — 设计稿走查与研发交付
  6. `ui-implementation-qa` — 界面实现还原度验收
  7. `ui-xr-spatial-layout` — XR 空间界面布局设计
  8. `ui-evolution-capture` — 开发经验沉淀
